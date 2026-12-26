-- Local demo data only. Never run this on the live database.
INSERT OR IGNORE INTO products (slug,name,scent,description,weight_g,burn_hours,price,stock,color,is_sample,material,includes) VALUES
('vanilla','فانيليا','الفانيليا','وصف تجريبي. هيتبدل بوصف الشمعة الحقيقي.',200,40,250,12,'#f0c75e',1,'كونكريت','غطا، طبق'),
('rose','ورد','الورد','وصف تجريبي. هيتبدل بوصف الشمعة الحقيقي.',200,40,250,8,'#c98a94',1,'ريزن','طبق'),
('oud','عود','العود','وصف تجريبي. هيتبدل بوصف الشمعة الحقيقي.',200,40,320,3,'#a8573a',1,'كونكريت','غطا، كوستر'),
('berry','توت بري','التوت البري','وصف تجريبي. هيتبدل بوصف الشمعة الحقيقي.',200,40,250,0,'#7d3f55',1,'ريزن','');
UPDATE shipping_rates SET fee = 60 WHERE governorate IN ('القاهرة','الجيزة');
UPDATE shipping_rates SET fee = 75 WHERE governorate = 'الإسكندرية';
