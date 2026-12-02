# SSH stdio bridge to a Linux PTY. A lost bridge hangs up its process group; it is never auto-restarted.
import os, sys, pty, json, base64, selectors, fcntl, termios, struct, signal
config = json.loads(base64.b64decode(sys.argv[1]))
pid, fd = pty.fork()
if pid == 0:
    os.chdir(config['directory'])
    os.execv('/bin/bash', ['bash', '-l'])
def size(cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', max(1,min(rows,500)), max(1,min(cols,500)),0,0))
size(config['cols'],config['rows'])
selector=selectors.DefaultSelector(); selector.register(fd,selectors.EVENT_READ);selector.register(sys.stdin,selectors.EVENT_READ)
def emit(event):
    print(json.dumps(event),flush=True)
pending=b''
try:
    while True:
        for key,_ in selector.select():
            if key.fileobj == fd:
                try: data=os.read(fd,65536)
                except OSError: data=b''
                if not data: raise EOFError()
                emit({'type':'data','bytes':list(data),'replay':False})
            else:
                data=os.read(sys.stdin.fileno(),65536)
                if not data: raise EOFError()
                pending+=data
                while b'\n' in pending:
                    line,pending=pending.split(b'\n',1);action=json.loads(line)
                    if action['kind']=='write': os.write(fd,bytes(action['bytes']))
                    elif action['kind']=='resize': size(action['size']['cols'],action['size']['rows'])
                    elif action['kind']=='status':
                        try:
                            active = any(info and info[0] != 'Z' and info[2] == pid
                                for entry in os.listdir('/proc') if entry.isdecimal() and int(entry) != pid
                                for info in [process_info(int(entry))])
                            emit({'type':'status','id':action['id'],'active':active})
                        except (OSError, RuntimeError):
                            emit({'type':'status','id':action['id'],'error':'Could not inspect terminal jobs'})
                    elif action['kind']=='close': raise EOFError()
except (EOFError, BrokenPipeError): pass
finally:
    stop_terminal_session(pid)
    emit({'type':'exit','code':None})
