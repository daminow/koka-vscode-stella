module command
import vscode/assist

fun task-line(before : string) : bool
  val text = before.trim
  text.starts-with("[ ]").is-just || text.starts-with("[x]").is-just || text.starts-with("[X]").is-just

pub fun suggestions(before : string, trigger : string) : list<suggestion>
  if !task-line(before) then []
  elif trigger == "@" then
    [suggest("work", "Рабочая задача."),
     suggest("waiting", "Нужен ответ или действие другого человека."),
     suggest("home", "Задача для дома."),
     suggest("phone", "Нужно позвонить."),
     suggest("errands", "Можно сделать по пути.")]
  elif trigger == "#" then
    [suggest("high", "Сделайте в первую очередь."),
     suggest("normal", "Выполните в обычном порядке."),
     suggest("low", "Можно отложить без последствий.")]
  else []
