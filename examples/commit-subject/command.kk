module command
import vscode/editor
import vscode/document

pub fun check-subject(line : string) : string
  val size = line.count
  if line.trim == "" then "Введите заголовок коммита."
  elif line.starts-with("#").is-just then "Первая строка — комментарий Git."
  elif line != line.trim then "Уберите пробелы по краям заголовка."
  elif size > 72 then "Сократите заголовок на " ++ (size - 72).show ++ " симв."
  elif line.ends-with(".").is-just then "Уберите точку в конце заголовка."
  else "Готово · " ++ size.show ++ " из 72"

pub fun label() : vscode string
  match active-document()
    Nothing -> "Откройте файл с сообщением коммита."
    Just(doc) -> check-subject(doc.first-line)
