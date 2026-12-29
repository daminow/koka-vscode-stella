module delivery

pub fun credits(distance : int) : int {
  distance
}

pub fun main() {
  println(credits(0).show)
  println(credits(3).show)
  println(credits(10).show)
}
