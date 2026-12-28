-- Private preview cache only. A changed document gets a new key, so a concurrent
-- query never associates the previous search text with the new metadata.
CREATE TABLE docs(id INTEGER PRIMARY KEY AUTOINCREMENT,path TEXT UNIQUE NOT NULL,stamp TEXT NOT NULL,facts TEXT NOT NULL,body TEXT NOT NULL);
CREATE VIRTUAL TABLE terms USING fts5(body,content='docs',content_rowid='id',tokenize='trigram');
CREATE VIRTUAL TABLE short_terms USING fts5(keys,content='',contentless_delete=1,detail=none,tokenize='ascii');
CREATE TRIGGER docs_ai AFTER INSERT ON docs BEGIN
  INSERT INTO terms(rowid,body) VALUES(new.id,new.body);
END;
CREATE TRIGGER docs_ad AFTER DELETE ON docs BEGIN
  INSERT INTO terms(terms,rowid,body) VALUES('delete',old.id,old.body);
  DELETE FROM short_terms WHERE rowid=old.id;
END;
