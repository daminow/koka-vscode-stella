module stella/server/hover

// Return the contiguous ASCII identifier token containing the UTF-16 column.
pub fun word-at(line : string, column : int) : string {
  fun token-char(c : char) : bool {
    val n = c.int
    (n >= 48 && n <= 57) || (n >= 65 && n <= 90) ||
    (n >= 97 && n <= 122) || n == 95
  }
  fun finish(offset : int, start : int, reversed : list<char>) : string {
    if column >= start && column < offset then reversed.reverse.string else ""
  }
  fun scan(cs : list<char>, offset : int, start : int, reversed : list<char>) : string {
    match cs {
      Nil -> finish(offset, start, reversed)
      Cons(c, more) -> {
        if token-char(c) then scan(more, offset + 1, start, Cons(c, reversed))
        else if column < offset then finish(offset, start, reversed)
        else {
          val next = offset + (if c.int > 65535 then 2 else 1)
          if column < next then "" else scan(more, next, next, Nil)
        }
      }
    }
  }
  if column < 0 then "" else scan(line.list, 0, 0, Nil)
}
