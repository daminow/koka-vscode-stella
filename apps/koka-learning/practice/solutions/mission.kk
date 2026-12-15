module mission

effect signal {
  fun battery() : int
}

pub fun ready() : signal bool {
  battery() >= 5
}

fun report(is-ready : bool) : console () {
  if is-ready then println("GO") else println("WAIT")
}

pub fun main() {
  val low = {
    with handler {
      fun battery() { 2 }
    }
    ready()
  }
  val full = {
    with handler {
      fun battery() { 9 }
    }
    ready()
  }
  report(low)
  report(full)
}
