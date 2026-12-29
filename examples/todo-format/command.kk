module command

// Only spaces and tabs count as checklist indentation or padding.
fun skip-padding(chars : list<char>) : list<char>
  match chars
    Nil -> Nil
    Cons(c,rest) ->
      if c == ' ' || c == '\t' then skip-padding(rest) else chars

fun task-line(line : string) : string
  val task = skip-padding(line.list).string
  val done = task.starts-with("[X]").is-just || task.starts-with("[x]").is-just
  val short = task.starts-with("[]").is-just
  if !done && !short && !task.starts-with("[ ]").is-just then line
  else
    val indent = line.list.take(line.count - task.count).string
    val marker = if done then "[x]" else "[ ]"
    val width = if short then 2 else 3
    val body = skip-padding(task.list.drop(width)).string
    if body == "" then indent ++ marker
    else indent ++ marker ++ " " ++ body

pub fun format-document(text : string) : string
  text.split("\n").map(fn(line) { task-line(line) }).join("\n")
