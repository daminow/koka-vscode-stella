module wrong-effect

fun invalid(): total () {
  println("unexpected console effect")
}

fun main() {
  invalid()
}

