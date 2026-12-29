module public-api

import vscode/workbench

pub fun fixture(host : workbench) : ioc disposable
  val output = create-output(host, "Reports")
  append-line(output, "Ready")
  output.dispose
  register-string-command(host, "demo.inspect", fn(_) { "ready" })
