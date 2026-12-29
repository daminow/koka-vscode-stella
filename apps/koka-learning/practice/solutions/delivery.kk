module delivery

pub fun credits(distance : int) : int {
  5 + distance * 2
}

pub fun main() {
  println(credits(0).show)
  println(credits(3).show)
  println(credits(10).show)
}
