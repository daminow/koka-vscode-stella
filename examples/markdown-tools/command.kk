module command

// Inline formatting only applies to one nonblank line.
fun inline-ok(text : string) : bool
  text.trim != "" && text.split("\n").join("") == text && text.split("\r").join("") == text

pub fun strong(text : string) : string
  if !inline-ok(text) || text != text.trim then text
  elif text.count > 4 && text.starts-with("**").is-just && text.ends-with("**").is-just then
    text.list.drop(2).take(text.count - 4).string
  else "**" ++ text ++ "**"

// Use a longer delimiter than any run of backticks in the selection.
fun ticks(chars : list<char>, run : int, best : int) : int
  match chars
    Nil -> best
    Cons(c,rest) ->
      val next = if c == '`' then run + 1 else 0
      ticks(rest, next, if next > best then next else best)

pub fun code(text : string) : string
  if !inline-ok(text) then text
  else
    val size = ticks(text.list, 0, 0) + 1
    val fence = text.list.take(size - 1).map(fn(c) { '`' }).string ++ "`"
    val pad = if text.starts-with("`").is-just || text.ends-with("`").is-just ||
                 (text.starts-with(" ").is-just && text.ends-with(" ").is-just) then " " else ""
    fence ++ pad ++ text ++ pad ++ fence

pub fun quote(text : string) : string
  if text.ends-with("\n").is-just then
    val body = text.list.take(text.count - 1).string
    "> " ++ body.split("\n").join("\n> ") ++ "\n"
  else "> " ++ text.split("\n").join("\n> ")

fun marker(level : int) : string
  if level == 1 then "# "
  elif level == 2 then "## "
  elif level == 3 then "### "
  elif level == 4 then "#### "
  elif level == 5 then "##### "
  else "###### "

fun title-text(text : string, levels : list<int>) : string
  match levels
    Nil -> text
    Cons(level,rest) ->
      if text.starts-with(marker(level)).is-just then text.list.drop(level + 1).string
      else title-text(text, rest)

pub fun heading(text : string, level : int) : string
  if !inline-ok(text) || level < 1 || level > 6 then text
  else marker(level) ++ title-text(text, [1,2,3,4,5,6])
