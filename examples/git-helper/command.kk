module command
import vscode/editor
import vscode/document

fun words(text : string) : list<string>
  val spaces = text.map(fn(c) { if c == '\t' then ' ' else c })
  spaces.split(" ").filter(fn(word) { word != "" })

fun with-subject(action : string -> string) : vscode string
  match active-document()
    Nothing -> "Откройте черновик коммита."
    Just(doc) ->
      val line = doc.first-line.trim
      if line == "" then "Введите заголовок в первой строке."
      elif line.starts-with("#").is-just then "Первая строка — комментарий Git."
      elif line.count > 4096 then "Заголовок длиннее 4096 символов."
      else action(line)

// All commands return suggestions. The original document stays unchanged.
pub fun clean() : vscode string
  with-subject(fn(line) { words(line).join(" ") })

pub fun check(limit : int) : vscode string
  with-subject(fn(line) {
    val size = line.count
    if limit < 1 || limit > 4096 then "Лимит должен быть от 1 до 4096."
    elif size > limit then "Сократите на " ++ (size - limit).show ++ " симв."
    elif line.ends-with(".").is-just then "Уберите точку в конце."
    else "Готово · " ++ size.show ++ " из " ++ limit.show
  })

fun identifier(value : string) : bool
  value != "" && value.count <= 40 &&
    value.list.all(fn(c) { c.is-alpha || c.is-digit || c == '-' || c == '_' }) &&
    !value.starts-with("-").is-just

pub fun format(kind : string, area : string, breaking : bool) : vscode string
  with-subject(fn(line) {
    val tag = kind.trim.to-lower
    val part = area.trim
    val scope = if part == "" then "" else "(" ++ part ++ ")"
    val mark = if breaking then "!" else ""
    if !identifier(tag) then "Проверьте тип коммита."
    elif part != "" && !identifier(part) then "Проверьте область изменения."
    else tag ++ scope ++ mark ++ ": " ++ words(line).join(" ")
  })

fun slug(text : string) : string
  val plain = text.to-lower.map(fn(c) {
    if c.is-alpha || c.is-digit || (c >= 'а' && c <= 'я') || c == 'ё' then c else ' '
  })
  words(plain).join("-").list.take(48).string.trim-right("-")

pub fun branch(group : string, ticket : int) : vscode string
  with-subject(fn(line) {
    val tag = group.trim.to-lower
    val issue = if ticket == 0 then "" else ticket.show ++ "-"
    val name = slug(line)
    if !identifier(tag) then "Проверьте префикс ветки."
    elif ticket < 0 then "Номер задачи не может быть отрицательным."
    elif name == "" then "Для имени ветки нужны буквы или цифры."
    else tag ++ "/" ++ issue ++ name
  })
