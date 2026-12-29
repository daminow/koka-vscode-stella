module model

import stella/server/hover
import std/core/string

fun term(line : string, keyword : string) : string {
  match line.trim.split(" ") {
    Cons(head, Cons(name, Nil)) -> if head == keyword then name else ""
    _ -> ""
  }
}

fun find(lines : list<string>, index : int, stop : int, name : string, last : int) : int {
  match lines {
    Nil -> last
    Cons(current, rest) ->
      if index >= stop || name == "" then last
      else find(rest, index + 1, stop, name, if term(current, "let") == name then index else last)
  }
}

pub fun definition(text : string, line : int, column : int) : int {
  val lines = text.split("\n")
  val name = match lines.drop(line) {
    Cons(current, _) -> if column >= current.count - current.trim-left.count + 4 && word-at(current, column) == term(current, "use") then term(current, "use") else ""
    _ -> ""
  }
  find(lines, 0, line, name, -1)
}

pub fun check-line(text : string, line : int) : string {
  val lines = text.split("\n")
  match lines.drop(line) {
    Cons(current, _) -> {
      val name = term(current, "use")
      if name != "" && find(lines, 0, line, name, -1) < 0
        then "Declare " ++ name ++ " with let before using it."
        else ""
    }
    _ -> ""
  }
}

pub fun hover(line : string, column : int) : string {
  val name = word-at(line, column)
  if name == "" then "" else "Term: " ++ name
}
