use super::*;

#[test]
fn unicode_coordinates_survive_format_and_parse() {
    let input = serde_json::json!({"text":"复核", "priority":"high", "dueDate":"2028-02-29"});
    let line = format_line(&input, "- ", false, None).unwrap();
    let source = format!("日程 🕰️\r\n\r\n{line}\r\n");
    let tasks = extract(&source);
    assert_eq!(tasks.len(), 1);
    let task = &tasks[0];
    assert_eq!(task.offset, source[..task.byte].encode_utf16().count());
    assert_eq!(task.priority.as_deref(), Some("high"));
    assert_eq!(task.due_date.as_deref(), Some("2028-02-29"));
    assert_eq!(task.text, "复核");
    assert_eq!(eol(&source), "\r\n");
}

#[test]
fn task_fields_do_not_allow_injected_lines_or_invalid_dates() {
    for input in [
        serde_json::json!({"text":"任务\n- [x] 第二行"}),
        serde_json::json!({"text":"日程","dueDate":"2027-02-29"}),
        serde_json::json!({"text":"任务","priority":"custom"}),
    ] {
        assert!(format_line(&input, "- ", false, None).is_err());
    }
}
