module command
import vscode/diagnostics

fun inspect-task(task : string, marker : string, normal : string) : list<issue>
  val body = task.list.drop(marker.count).string
  val spaced = body.starts-with(" ").is-just || body.starts-with("\t").is-just
  if body == "" then
    [problem(marker, "Добавьте описание задачи.")]
  elif marker != normal then
    val replacement = if spaced then normal else normal ++ " "
    [fix(marker, "Неверная запись флажка.", "Заменить на " ++ normal, replacement)]
  elif !spaced then
    [fix(marker, "После флажка нужен пробел.", "Добавить пробел", marker ++ " ")]
  else []

pub fun check-line(line : string) : list<issue>
  val task = line.trim
  if task.starts-with("[ ]").is-just then inspect-task(task, "[ ]", "[ ]")
  elif task.starts-with("[x]").is-just then inspect-task(task, "[x]", "[x]")
  elif task.starts-with("[]").is-just then inspect-task(task, "[]", "[ ]")
  elif task.starts-with("[  ]").is-just then inspect-task(task, "[  ]", "[ ]")
  elif task.starts-with("[X]").is-just then inspect-task(task, "[X]", "[x]")
  // Cyrillic letters can look like the Latin x.
  elif task.starts-with("[х]").is-just then inspect-task(task, "[х]", "[x]")
  elif task.starts-with("[Х]").is-just then inspect-task(task, "[Х]", "[x]")
  else []
