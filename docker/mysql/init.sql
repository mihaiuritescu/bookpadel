-- Runs once, when the database volume is first created.
CREATE DATABASE IF NOT EXISTS bookpadel_test;
GRANT ALL PRIVILEGES ON bookpadel_test.* TO 'bookpadel'@'%';
