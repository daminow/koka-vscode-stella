module scoreboard

pub fun label(score : int) : string {
  "Score " ++ score.show
}

pub fun announce(score : int) : console () {
  println(label(score))
}

pub fun main() {
  announce(7)
  announce(12)
}
