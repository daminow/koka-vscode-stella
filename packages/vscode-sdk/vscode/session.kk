module vscode/session

import std/num/int32
import vscode/bridge

pub type language-session
pub type session-target
pub type running-session

pub extern start-operation(session : language-session, target : session-target) : host-operation<running-session>
  js inline "(#1).startOperation(#2)"

pub extern ready-operation(session : language-session) : host-operation<running-session>
  js inline "(#1).readyOperation()"

pub extern stop-operation(session : language-session) : host-operation<host-void>
  js inline "(#1).stopOperation()"

pub extern dispose-operation(session : language-session) : host-operation<host-void>
  js inline "(#1).disposeOperation()"

// A negative value ends automatic recovery after the configured attempts.
pub fun retry-delay(attempt : int32, delays : vector<int32>) : int32
  match delays.at(attempt.int)
    Just(ms) | ms >= 0.int32 && ms <= 60000.int32 -> ms
    _ -> (0 - 1).int32
