import Foundation

@main
enum ExchangeTests {
    static func main() throws {
        let fm = FileManager.default
        let home = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let input = home.appendingPathComponent("input")
        let stage = home.appendingPathComponent("Libraries/.exchange-test")
        let item = input.appendingPathComponent("日记 🗒️.md")
        let data = Data("# 你好\r\n- [ ] 收件箱\r\n".utf8)
        try fm.createDirectory(at: home, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: home) }
        try fm.createDirectory(at: input, withIntermediateDirectories: false)
        try fm.createDirectory(at: stage, withIntermediateDirectories: true)
        try data.write(to: item)
        try Data("skip".utf8).write(to: input.appendingPathComponent("secret.key"))
        try Data("skip".utf8).write(to: input.appendingPathComponent(".hidden.md"))
        let exchange = Exchange(stage: stage.path, types: "md png", name: "DotMorn-ac12-34",
                                count: 16, depth: 4, single: 1000, max: 1024)
        let output = try exchange.staging(home: home)
        precondition((try? exchange.staging(home: input)) == nil)
        let skipped = try exchange.transfer(from: input, to: output)
        precondition(skipped == 2)
        let copy = output.appendingPathComponent(item.lastPathComponent)
        let actual = try Data(contentsOf: copy)
        precondition(actual == data)
        try Data("changed".utf8).write(to: item)
        precondition((try? exchange.transfer(from: input, to: output)) == nil)
        let unchanged = try Data(contentsOf: copy)
        precondition(unchanged == data)
        let unsafe = home.appendingPathComponent("linked")
        try fm.createDirectory(at: unsafe, withIntermediateDirectories: false)
        try fm.createSymbolicLink(at: unsafe.appendingPathComponent("link.md"), withDestinationURL: item)
        precondition((try? exchange.transfer(from: unsafe, to: output)) == nil)
        let excess = home.appendingPathComponent("oversize")
        try fm.createDirectory(at: excess, withIntermediateDirectories: false)
        try Data(repeating: 0, count: 1025).write(to: excess.appendingPathComponent("large.md"))
        precondition((try? exchange.transfer(from: excess, to: output)) == nil)
        let payload = try Data(contentsOf: URL(fileURLWithPath: "tests/fixtures/portable.json"))
        let files = try JSONSerialization.jsonObject(with: payload) as! [String: Any]
        precondition(files.count == 6)
        let source = home.appendingPathComponent("corpus")
        let target = home.appendingPathComponent("Libraries/.exchange-portable")
        let published = home.appendingPathComponent("export")
        try fm.createDirectory(at: source, withIntermediateDirectories: false)
        try fm.createDirectory(at: target, withIntermediateDirectories: false)
        try fm.createDirectory(at: published, withIntermediateDirectories: false)
        var expected: [String: Data] = [:]
        for (name, value) in files {
            let content: Data
            if let text = value as? String {
                content = Data(text.utf8)
            } else {
                let binary = value as! [String: String]
                content = Data(base64Encoded: binary["base64"]!)!
            }
            expected[name] = content
            let path = source.appendingPathComponent(name)
            try fm.createDirectory(at: path.deletingLastPathComponent(), withIntermediateDirectories: true)
            try content.write(to: path, options: [.withoutOverwriting])
        }
        let portable = Exchange(stage: target.path, types: "md base canvas csv png", name: "DotMorn-bc12-56",
                                count: 16, depth: 4, single: 1000, max: 1024)
        let checked = try portable.staging(home: home)
        let importSkips = try portable.transfer(from: source, to: checked)
        let exportSkips = try portable.transfer(from: checked, to: published)
        precondition(importSkips == 0 && exportSkips == 0)
        for (name, content) in expected {
            let actual = try Data(contentsOf: published.appendingPathComponent(name))
            precondition(actual == content)
        }
        print("Swift import and export passed the shared 6-file byte comparison")
        print("Swift exchange passed: scoped staging, UTF-8/CRLF, skip, existing file, symlink, limits")
    }
}
