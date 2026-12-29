module lesson

import vscode/editor

pub fun current-file-label() : vscode string
  file-name-or("Нет открытого файла")
