module wrong-effect

import vscode/workbench

pub fun fixture(host : workbench) : total output-channel
  create-output(host, "Reports")
