CREATE TABLE customers (
  id INT PRIMARY KEY,
  full_name TEXT NOT NULL,
  email VARCHAR(100) NOT NULL
);

CREATE TABLE addresses (
  id INT PRIMARY KEY,
  customer_id INT REFERENCES customers(id),
  city TEXT,
  postcode TEXT
);

CREATE TABLE orders (
  id INT PRIMARY KEY,
  customer_id INT REFERENCES customers(id),
  total_amount NUMERIC(9,2) NOT NULL,
  status TEXT,
  currency CHAR(3) NOT NULL,
  ordered_at TIMESTAMP
);

CREATE TABLE suppliers (
  id INT PRIMARY KEY,
  company TEXT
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
  stock BIGINT NOT NULL
);

CREATE TABLE payments (
  id INT PRIMARY KEY,
  order_id INT REFERENCES orders(id),
  amount NUMERIC(12,2)
);

CREATE TABLE shipments (
  id INT PRIMARY KEY,
  order_id INT REFERENCES orders(id),
  destination INT REFERENCES addresses(id)
);

CREATE TABLE refunds (
  id INT PRIMARY KEY,
  payment_id INT REFERENCES payments(id)
);
