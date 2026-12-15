module wrong-type

import vscode/workbench

pub fun fixture(host : workbench) : ioc disposable
  register-string-command(host, "demo.inspect", fn(_) { 42 })
