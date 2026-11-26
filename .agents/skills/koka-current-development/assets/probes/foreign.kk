module foreign

extern host-upper(value: string): string
  js inline "(#1).toUpperCase()"

extern host-call(action: (string) -> string, value: string): string
  js inline "(#1)(#2)"

fun main() {
  println(host-upper("koka"))
  println(host-call(fn(value) { "callback: " ++ value }, "ok"))
}

