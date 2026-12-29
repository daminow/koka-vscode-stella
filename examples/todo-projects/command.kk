module command
import vscode/symbols

fun task-line(text : string) : bool
  text.starts-with("[ ]").is-just ||
    text.starts-with("[x]").is-just ||
    text.starts-with("[X]").is-just

pub fun symbol-role(before : string, name : string, after : string) : role
  val left = before.trim
  if left == "project" && after.trim == "" then definition()
  elif task-line(left) then reference()
  else skip-symbol()
