module effects

pub fun double(n : int) : int {
  n + n
}

pub fun say(message : string) : console () {
  println(message)
}

effect ask {
  fun question() : int
}

pub fun answer() : ask int {
  question() + 1
}

pub fun main() {
  with handler {
    fun question() { 41 }
  }
  say(double(answer()).show)
}
