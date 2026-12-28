use dotmorn_vault::{markdown, tasks};
use serde_json::{json, Value};
#[test]
fn compare_legacy_parser() {
    let samples: Value =
        serde_json::from_str(include_str!("../../../tests/fixtures/knowledge.json")).unwrap();
    let mut failed = 0;
    for (index, fixture) in samples.as_array().unwrap().iter().enumerate() {
        let source = fixture["source"].as_str().unwrap();
        let (tags, links) = markdown::references(source);
        let parsed = json!({"tasks":tasks::extract(source),"links":links,"tags":tags});
        for k in ["tags", "links", "tasks"] {
            if parsed[k] != fixture["expected"][k] {
                eprintln!(
                    "sample {index} {k}\nexpected {}\nreceived {}",
                    fixture["expected"][k], parsed[k]
                );
                failed += 1;
            }
        }
    }
    assert_eq!(failed, 0);
}
