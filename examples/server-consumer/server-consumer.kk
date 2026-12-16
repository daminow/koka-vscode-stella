module server-consumer

import stella/server/hover

pub fun hover(line : string, column : int) : string {
  val token = word-at(line, column)
  if token == "" then "" else "Word: " ++ token
}
