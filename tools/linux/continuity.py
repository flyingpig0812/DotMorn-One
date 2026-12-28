"""Check the installed app across upgrade, repair or reinstall in a disposable guest."""
from pathlib import Path
import argparse

from smoke import run

NAME = "跨安装.md"
BODY = "# 同一份笔记\n- [ ] 一次写入 📝\n"


def create(root, invoke, until, execute):
    assert invoke("vault", "create", NAME[:-3], BODY)["path"] == NAME
    assert (root / NAME).read_bytes() == BODY.encode()
    print("PASS persisted upgrade fixture")


def verify(root, invoke, until, execute):
    assert invoke("vault", "read", NAME)["text"] == BODY
    assert (root / NAME).read_bytes() == BODY.encode()
    until(lambda: invoke("work", "query", "一次写入", "", "全部", "", 10)["total"] == 1)
    until(lambda: any("一次写入" in item["text"] for item in invoke("knowledge", "tasks", str(root))))
    print("PASS retained workspace, original bytes, search and task")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("folder", type=Path, help="Dedicated temporary directory, empty on first run")
    parser.add_argument("action", choices=("create", "verify"))
    args = parser.parse_args()
    folder = args.folder.resolve(strict=True)
    if folder == Path.home() or (args.action == "create" and any(folder.iterdir())):
        parser.error("Expected a dedicated test folder")
    check = args.action == "verify"
    run(args.binary, folder, scenario=verify if check else create, reopen=check)
