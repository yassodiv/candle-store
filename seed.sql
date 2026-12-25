-- Local demo data only. Never run this on the live database.
INSERT OR IGNORE INTO products (slug,name,scent,description,weight_g,burn_hours,price,stock,color,is_sample) VALUES
('vanilla','فانيليا','دافية وحلوة','وصف تجريبي. هيتبدل بوصف الشمعة الحقيقي.',200,40,250,12,'#f0c75e',1),
('lavender','لافندر','هادية وناعمة','وصف تجريبي. هيتبدل بوصف الشمعة الحقيقي.',200,40,250,8,'#a98bd6',1),
('oud','عود','عميقة وشرقية','وصف تجريبي. هيتبدل بوصف الشمعة الحقيقي.',200,40,320,3,'#a8573a',1),
('mint','نعناع','منعشة وخفيفة','وصف تجريبي. هيتبدل بوصف الشمعة الحقيقي.',200,40,250,0,'#6fb59a',1);
UPDATE shipping_rates SET fee = 60 WHERE governorate IN ('القاهرة','الجيزة');
UPDATE shipping_rates SET fee = 75 WHERE governorate = 'الإسكندرية';
