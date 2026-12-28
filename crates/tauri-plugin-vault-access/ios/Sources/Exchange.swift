import Foundation

enum ExchangeFailure: Error {
    case missingGrant, invalidDirectory, outOfBounds, incomplete, invalidItem
}

struct Exchange: Decodable {
    let stage: String
    let types: String
    let name: String
    let count: Int
    let depth: Int
    let single: Int
    let max: Int

    func staging(home: URL) throws -> URL {
        let folder = URL(fileURLWithPath: stage, isDirectory: true).resolvingSymlinksInPath()
        let base = home.resolvingSymlinksInPath().standardizedFileURL.path + "/"
        let info = try folder.resourceValues(forKeys: [.isDirectoryKey])
        guard folder.path.hasPrefix(base),
              folder.deletingLastPathComponent().lastPathComponent == "Libraries",
              folder.lastPathComponent.hasPrefix(".exchange-"), info.isDirectory == true,
              name.range(of: "^DotMorn-[a-f0-9-]+$", options: .regularExpression) != nil else {
            throw ExchangeFailure.invalidDirectory
        }
        return folder
    }

    /// Copy only supported, regular files. No metadata, symlinks or overwrite.
    /// The same limits are verified independently by the Rust library.
    func transfer(from source: URL, to destination: URL) throws -> Int {
        let fm = FileManager.default
        let extensions = Set(types.split(separator: " ").map(String.init))
        var items = 0, bytes = 0, skipped = 0
        func visit(_ source: URL, _ destination: URL, _ level: Int) throws {
            let fields: Set<URLResourceKey> = [.isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey]
            let files = try fm.contentsOfDirectory(at: source, includingPropertiesForKeys: Array(fields))
            for file in files {
                items += 1
                guard items <= count, level <= depth else { throw ExchangeFailure.outOfBounds }
                let info = try file.resourceValues(forKeys: fields)
                let title = file.lastPathComponent
                guard info.isSymbolicLink != true, !title.isEmpty,
                      !title.contains("/"), !title.contains("\\") else { throw ExchangeFailure.invalidItem }
                if title.hasPrefix(".") { skipped += 1; continue }
                let target = destination.appendingPathComponent(title, isDirectory: info.isDirectory == true)
                if info.isDirectory == true {
                    try fm.createDirectory(at: target, withIntermediateDirectories: false)
                    try visit(file, target, level + 1)
                } else {
                    guard info.isRegularFile == true else { throw ExchangeFailure.invalidItem }
                    if !extensions.contains(file.pathExtension.lowercased()) { skipped += 1; continue }
                    guard let size = info.fileSize, size >= 0, size <= single, size <= max - bytes else {
                        throw ExchangeFailure.outOfBounds
                    }
                    let handle = try FileHandle(forReadingFrom: file)
                    defer { try? handle.close() }
                    var data = Data()
                    while let chunk = try handle.read(upToCount: 65536), !chunk.isEmpty {
                        guard chunk.count <= size - data.count else { throw ExchangeFailure.incomplete }
                        data.append(chunk)
                    }
                    guard size == data.count else { throw ExchangeFailure.incomplete }
                    bytes += size
                    try data.write(to: target, options: [.withoutOverwriting])
                }
            }
        }
        try visit(source, destination, 0)
        return skipped
    }
}
