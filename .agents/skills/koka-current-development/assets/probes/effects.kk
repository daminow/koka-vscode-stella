module effects

effect ask {
  fun question(): int
}

fun answer(): ask int {
  question() + 1
}

fun main() {
  with handler {
    fun question() { 41 }
  }
  println(answer())
}
