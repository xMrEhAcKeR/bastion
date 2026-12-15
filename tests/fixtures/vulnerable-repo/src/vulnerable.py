import subprocess
import os

def run_user_command(user_input):
    # Vulnerable: command injection
    subprocess.call(user_input, shell=True)

def sql_query(conn, user_id):
    # Vulnerable: SQL injection
    query = f"SELECT * FROM users WHERE id = {user_id}"
    return conn.execute(query)

def load_config():
    # Hardcoded path with potential traversal
    path = os.path.join("/tmp", "..", "etc", "passwd")
    return open(path).read()
