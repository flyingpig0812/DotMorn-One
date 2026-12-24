-- 历史版本 38 测试夹具，仅供隔离迁移测试使用。应用自动管理索引。
BEGIN IMMEDIATE;
CREATE TABLE docs (
  path TEXT NOT NULL UNIQUE,
  stamp TEXT NOT NULL,
  payload TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE VIRTUAL TABLE terms USING fts5(body, content='docs', content_rowid='rowid', tokenize='trigram');
CREATE TRIGGER docs_ai AFTER INSERT ON docs BEGIN
  INSERT INTO terms(rowid,body) VALUES(new.rowid,new.body);
END;
CREATE TRIGGER docs_ad AFTER DELETE ON docs BEGIN
  INSERT INTO terms(terms,rowid,body) VALUES('delete',old.rowid,old.body);
END;
CREATE TRIGGER docs_au AFTER UPDATE ON docs BEGIN
  INSERT INTO terms(terms,rowid,body) VALUES('delete',old.rowid,old.body);
  INSERT INTO terms(rowid,body) VALUES(new.rowid,new.body);
END;
PRAGMA user_version=38;
COMMIT;
