import MySQLdb
import os

def init_db():
    print("Connecting to MySQL...")
    try:
        
        db = MySQLdb.connect(
            host="localhost",
            user="root",
            passwd="Pranav4@"
        )
        cursor = db.cursor()
        
        print("Connected! Executing setup_database.sql...")
        
        with open('setup_database.sql', 'r') as f:
            sql_script = f.read()
            
        statements = sql_script.split(';')
        
        for statement in statements:
            if statement.strip():
                try:
                    cursor.execute(statement)
                    print(f"Executed: {statement[:50]}...")
                except Exception as e:
                    print(f"Error executing statement: {e}")
                    
                    
        db.commit()
        db.close()
        print("Database setup completed successfully!")
        
    except MySQLdb.OperationalError as e:
        print(f"Operational Error: {e}")
        print("Ensure MySQL is running and the password is correct.")
    except Exception as e:
        print(f"An error occurred: {e}")

if __name__ == "__main__":
    init_db()
