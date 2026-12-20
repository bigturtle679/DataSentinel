CREATE TABLE customers (
  id INT PRIMARY KEY,
  name TEXT NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  age INT
);

CREATE TABLE addresses (
  id INT PRIMARY KEY,
  customer_id INT REFERENCES customers(id),
  city TEXT
);

CREATE TABLE orders (
  id INT PRIMARY KEY,
  customer_id INT REFERENCES customers(id),
  total_amount NUMERIC(12,2) NOT NULL,
  status TEXT DEFAULT 'pending',
  ordered_at TIMESTAMP
);

CREATE TABLE suppliers (
  id INT PRIMARY KEY,
  company TEXT NOT NULL
);

CREATE TABLE categories (
  id INT PRIMARY KEY,
  title TEXT UNIQUE
);

CREATE TABLE products (
  id INT PRIMARY KEY,
  sku VARCHAR(50) UNIQUE,
  category_id INT REFERENCES categories(id),
  supplier_id INT REFERENCES suppliers(id)
);

CREATE TABLE order_items (
  order_id INT REFERENCES orders(id),
  product_id INT REFERENCES products(id),
  quantity INT,
  PRIMARY KEY(order_id, product_id)
);

CREATE TABLE inventory (
  product_id INT PRIMARY KEY REFERENCES products(id),
  stock INT NOT NULL
);

CREATE TABLE payments (
  id INT PRIMARY KEY,
  order_id INT REFERENCES orders(id),
  amount NUMERIC(12,2)
);

CREATE TABLE shipments (
  id INT PRIMARY KEY,
  order_id INT REFERENCES orders(id),
  destination INT REFERENCES customers(id)
);
