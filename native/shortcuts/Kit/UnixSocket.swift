// SPDX-License-Identifier: GPL-3.0-or-later
// A blocking Unix socket: all an action needs, as it does one thing at a
// time on a thread of its own. Reads and writes give up after a while, so
// a core that stops answering never holds a shortcut for good; the core
// answers a wait within half a minute whatever its run is doing.
import Foundation

#if canImport(Darwin)
  import Darwin
#else
  import Glibc
#endif

/** Bytes to and from the core. Tests give their own. */
public protocol ByteStream: AnyObject {
  func write(_ bytes: Data) throws
  /** Up to `max` bytes; empty once the other end has closed. */
  func read(max: Int) throws -> Data
  func close()
}

public final class UnixSocket: ByteStream {
  private var fd: Int32

  private init(fd: Int32) {
    self.fd = fd
  }

  deinit {
    close()
  }

  /**
   * Connects to the socket at `path`. Nothing there, or nothing listening,
   * is `notRunning`; a path too long, or one the sandbox refuses, is
   * `unreachable`.
   */
  public static func connect(path: String, timeoutSeconds: Int = 60) throws -> UnixSocket {
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    let bytes = Array(path.utf8)
    let room = MemoryLayout.size(ofValue: address.sun_path)
    guard bytes.count < room else { throw ShortcutsError.unreachable }
    withUnsafeMutableBytes(of: &address.sun_path) { buffer in
      buffer.copyBytes(from: bytes)
      buffer[bytes.count] = 0
    }
    #if canImport(Darwin)
      let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    #else
      let fd = socket(AF_UNIX, Int32(SOCK_STREAM.rawValue), 0)
    #endif
    guard fd >= 0 else { throw ShortcutsError.unreachable }
    let stream = UnixSocket(fd: fd)
    #if canImport(Darwin)
      // A write to a core that has gone fails, rather than end the extension.
      var on: Int32 = 1
      setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
    #endif
    var wait = timeval(tv_sec: timeoutSeconds, tv_usec: 0)
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &wait, socklen_t(MemoryLayout<timeval>.size))
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &wait, socklen_t(MemoryLayout<timeval>.size))
    let result = withUnsafePointer(to: &address) { pointer in
      pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        Foundation.connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
      }
    }
    if result != 0 {
      let code = errno
      stream.close()
      switch code {
      case ENOENT, ECONNREFUSED: throw ShortcutsError.notRunning
      default: throw ShortcutsError.unreachable
      }
    }
    return stream
  }

  public func write(_ bytes: Data) throws {
    guard fd >= 0 else { throw ShortcutsError.lost }
    try bytes.withUnsafeBytes { (buffer: UnsafeRawBufferPointer) in
      var sent = 0
      while sent < buffer.count {
        #if canImport(Darwin)
          let flags: Int32 = 0
        #else
          let flags = Int32(MSG_NOSIGNAL)
        #endif
        let count = send(fd, buffer.baseAddress! + sent, buffer.count - sent, flags)
        if count < 0 {
          if errno == EINTR { continue }
          throw ShortcutsError.lost
        }
        sent += count
      }
    }
  }

  public func read(max: Int) throws -> Data {
    guard fd >= 0 else { throw ShortcutsError.lost }
    var buffer = [UInt8](repeating: 0, count: max)
    while true {
      let count = recv(fd, &buffer, max, 0)
      if count < 0 {
        if errno == EINTR { continue }
        throw ShortcutsError.lost
      }
      return Data(buffer[0..<count])
    }
  }

  public func close() {
    if fd >= 0 {
      #if canImport(Darwin)
        Darwin.close(fd)
      #else
        Glibc.close(fd)
      #endif
      fd = -1
    }
  }
}
