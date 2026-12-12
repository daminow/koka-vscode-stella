module notes

pub fun explain(effect-name : string) : string {
  match effect-name {
    "console" -> "Функция может взаимодействовать с консолью."
    "exn" -> "Функция может завершиться исключением."
    "div" -> "Для завершения функции нет гарантии."
    _ -> ""
  }
}
