module command
import vscode/extension

// One task syntax for commands, formatting, checks and navigation.
fun marker(line : string) : string
  val text = line.unindent
  if text.starts("[ ]") then "[ ]"
  elif text.starts("[x]") then "[x]"
  elif text.starts("[X]") then "[X]"
  elif text.starts("[]") then "[]"
  elif text.starts("[х]") then "[х]"
  elif text.starts("[Х]") then "[Х]"
  else ""

fun is-task(line : string) : bool
  marker(line) != ""

fun checkbox(done : bool) : string
  if done then "[x]" else "[ ]"

fun render(line : string, done : bool, body : string) : string
  val space = if body == "" then "" else " "
  line.indent-of ++ checkbox(done) ++ space ++ body

pub fun format-line(line : string) : string
  val mark = marker(line)
  if mark == "" then line
  else
    val done = mark != "[ ]" && mark != "[]"
    render(line, done, line.unindent.drop-start(mark).unindent)

pub fun check-line(line : string) : list<issue>
  val normal = format-line(line)
  if !is-task(line) then []
  elif normal.unindent == marker(normal) then
    [problem(marker(line), "Добавьте описание задачи.")]
  elif normal != line then
    [fix-line(normal, "Проверьте флажок и пробел.", "Исправить запись задачи")]
  else []

// Palette commands. The SDK handles selections and line endings.
pub fun help() : vscode string
  "Задача: [ ] Позвонить +work @phone #high. Объявление проекта: project +work"

pub fun toggle(line : string) : string
  val text = format-line(line)
  if !is-task(text) then line
  else render(text, marker(text) == "[ ]", text.unindent.drop-start(marker(text)).unindent)

pub fun tag(line : string, label : string) : string
  val item = "@" ++ label
  val text = format-line(line)
  if !is-task(text) || text.unindent == marker(text) then line
  elif text.to-lower.split("\t").join(" ").split(" ").any(fn(word) { word == item }) then line
  else text ++ " " ++ item

fun priority(level : int) : string
  if level == 1 then " #high"
  elif level == 2 then " #normal"
  elif level == 3 then " #low"
  else ""

pub fun task(line : string, level : int, done : bool) : string
  val text = line.unindent
  if text == "" || is-task(text) || text.starts("project ") || text.starts("project\t") || text.starts("#") || text.starts("//") then line
  else render(line, done, text ++ priority(level))

// The same descriptions appear in the completion list and on hover.
pub fun suggestions(before : string, trigger : string) : list<suggestion>
  if !is-task(before) then []
  elif trigger == "@" then
    [suggest("work", "Рабочая задача."),
     suggest("home", "Задача для дома."),
     suggest("phone", "Нужно позвонить."),
     suggest("waiting", "Ждём ответа.")]
  elif trigger == "#" then
    [suggest("high", "Сделайте в первую очередь."),
     suggest("normal", "Обычный приоритет."),
     suggest("low", "Можно отложить.")]
  else []

pub fun symbol-role(before : string, name : string, after : string) : role
  if before.trim == "project" && after.trim == "" then definition()
  elif is-task(before) then reference()
  else skip-symbol()
