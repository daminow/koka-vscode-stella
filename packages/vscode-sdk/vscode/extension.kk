module vscode/extension

pub import vscode/editor
pub import vscode/diagnostics
pub import vscode/assist
pub import vscode/symbols

pub fun starts(text : string, part : string) : bool
  text.starts-with(part).is-just

// Keep indentation separate from content without trimming trailing spaces.
fun skip-space(chars : list<char>) : list<char>
  match chars
    Nil -> Nil
    Cons(c,rest) ->
      if c == ' ' || c == '\t' then skip-space(rest) else chars

pub fun unindent(text : string) : string
  skip-space(text.list).string

pub fun indent-of(text : string) : string
  text.list.take(text.count - text.unindent.count).string

pub fun drop-start(text : string, part : string) : string
  if text.starts(part) then text.list.drop(part.count).string else text
