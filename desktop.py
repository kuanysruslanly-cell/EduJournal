import threading
import webview
from werkzeug.serving import make_server
from app import app

HOST = "127.0.0.1"
PORT = 8000

server = make_server(HOST, PORT, app, threaded=True)

def run_server():
    server.serve_forever()

server_thread = threading.Thread(
    target=run_server,
    daemon=True
)
server_thread.start()

window = webview.create_window(
    title="EduJournal | Электрондық журнал",
    url=f"http://{HOST}:{PORT}",
    width=1300,
    height=850,
    min_size=(900, 600),
    resizable=True
)

def close_server():
    server.shutdown()

window.events.closed += close_server

webview.start()