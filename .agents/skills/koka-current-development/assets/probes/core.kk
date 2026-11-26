module core

type status {
  Ready
  Failed(message: string)
}

fun label(value: status): string {
  match value {
    Ready -> "ready"
    Failed(message) -> "failed: " ++ message
  }
}

fun main() {
  println(label(Ready))
  println(label(Failed("invalid input")))
}

