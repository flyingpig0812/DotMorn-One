import Foundation
import Tauri
import UIKit
import UniformTypeIdentifiers

private struct Palette: Decodable {
    let theme: String
}

final class VaultAccessPlugin: Plugin, UIDocumentPickerDelegate {
    private let key = "app.dotmorn.access.folder"
    private let queue = DispatchQueue(label: "app.dotmorn.access.files", qos: .userInitiated)
    private var pending: Invoke?

    @objc public func style(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(Palette.self)
        DispatchQueue.main.async {
            self.manager.viewController?.view.window?.overrideUserInterfaceStyle = args.theme == "dark" ? .dark : .light
            invoke.resolve(["theme": args.theme])
        }
    }

    private func remember(_ folder: URL) throws {
        let bookmark = try folder.bookmarkData(options: [.minimalBookmark], includingResourceValuesForKeys: nil, relativeTo: nil)
        UserDefaults.standard.set(bookmark, forKey: key)
    }

    private func withFolder<T>(_ action: (URL) throws -> T) throws -> T {
        guard let bookmark = UserDefaults.standard.data(forKey: key) else { throw ExchangeFailure.missingGrant }
        var stale = false
        let folder = try URL(resolvingBookmarkData: bookmark, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
        guard folder.startAccessingSecurityScopedResource() else { throw ExchangeFailure.missingGrant }
        defer { folder.stopAccessingSecurityScopedResource() }
        guard try folder.resourceValues(forKeys: [.isDirectoryKey]).isDirectory == true else {
            throw ExchangeFailure.invalidDirectory
        }
        if stale { try remember(folder) }
        return try action(folder)
    }

    @objc public func inspect(_ invoke: Invoke) {
        queue.async {
            let title = try? self.withFolder { $0.lastPathComponent }
            invoke.resolve(["granted": title != nil, "name": title ?? ""])
        }
    }

    @objc public func forget(_ invoke: Invoke) {
        queue.async {
            UserDefaults.standard.removeObject(forKey: self.key)
            invoke.resolve(["granted": false, "name": ""])
        }
    }

    @objc public func grant(_ invoke: Invoke) {
        DispatchQueue.main.async {
            guard self.pending == nil, let view = self.manager.viewController,
                  view.presentedViewController == nil else {
                invoke.reject("请关闭当前弹窗后重新授权")
                return
            }
            self.pending = invoke
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
            picker.allowsMultipleSelection = false
            picker.delegate = self
            view.present(picker, animated: true)
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        pending?.reject("已取消目录授权")
        pending = nil
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let invoke = pending else { return }
        pending = nil
        queue.async {
            do {
                guard let folder = urls.first, folder.startAccessingSecurityScopedResource() else {
                    throw ExchangeFailure.missingGrant
                }
                defer { folder.stopAccessingSecurityScopedResource() }
                guard try folder.resourceValues(forKeys: [.isDirectoryKey]).isDirectory == true else {
                    throw ExchangeFailure.invalidDirectory
                }
                try self.remember(folder)
                invoke.resolve(["granted": true, "name": folder.lastPathComponent])
            } catch {
                invoke.reject("无法保存目录授权，请重新选择")
            }
        }
    }

    private func exchange(_ invoke: Invoke, publishing: Bool) throws {
        let args = try invoke.parseArgs(Exchange.self)
        queue.async {
            do {
                let local = try args.staging(home: URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true))
                let skipped = try self.withFolder { folder -> Int in
                    let coordinator = NSFileCoordinator(filePresenter: nil)
                    var error: NSError?
                    var result: Result<Int, Error> = .failure(ExchangeFailure.incomplete)
                    if publishing {
                        coordinator.coordinate(writingItemAt: folder, options: .forMerging, error: &error) { base in
                            result = Result {
                                let output = base.appendingPathComponent(args.name, isDirectory: true)
                                try FileManager.default.createDirectory(at: output, withIntermediateDirectories: false)
                                return try args.transfer(from: local, to: output)
                            }
                        }
                    } else {
                        coordinator.coordinate(readingItemAt: folder, options: [], error: &error) { base in
                            result = Result { try args.transfer(from: base, to: local) }
                        }
                    }
                    if let error = error { throw error }
                    return try result.get()
                }
                invoke.resolve(["skipped": skipped, "name": args.name])
            } catch {
                invoke.reject(publishing
                    ? "导出失败，新建目录可能不完整，原文件未改动"
                    : "导入失败，请检查文件名、授权、大小和云端下载状态")
            }
        }
    }

    @objc public func collect(_ invoke: Invoke) throws { try exchange(invoke, publishing: false) }
    @objc public func publish(_ invoke: Invoke) throws { try exchange(invoke, publishing: true) }
}

@_cdecl("init_plugin_vault_access")
public func initPlugin() -> Plugin { VaultAccessPlugin() }
