-- Local demo data only. Never run this on the live database.
-- Every value is a placeholder until the owner changes it in the dashboard. Rock Candle's price, extras and
-- preparation time came from the candle maker; the rest is made up. seed-photos.mjs adds the pictures.
INSERT OR IGNORE INTO products (slug,name,scent,description,weight_g,burn_hours,price,stock,color,is_sample,material,includes,size,wick,ready_in,made_to_order) VALUES
('rock','Rock Candle','العود','شمعة طالعة من كوباية شكلها صخر مكسور، وفي الشرخ لمعة دهبي.',100,20,499,0,'#6d6f72',1,'كونكريت','غطا، كوستر، كارت','8 × 12 سم','فتيلين قطن','من يومين لأسبوع',1),
('ribbed','الكوباية المضلعة','الفانيليا','كوباية بضلوع وغطا منقوش، بلونين داخلين في بعض.',200,40,549,0,'#7a2a40',1,'كونكريت','غطا، كوستر، كارت','10 × 9 سم','فتيلين قطن','من يومين لأسبوع',1),
('round','الكوباية الكروية','الورد','كوباية مدوّرة بغطا، وعروق ألوان مابتتكررش من قطعة للتانية.',200,40,549,0,'#5b84ad',1,'كونكريت','غطا، كارت','9 × 9 سم','فتيل قطن واحد','من يومين لأسبوع',1),
('glass','شمعة الزجاج','التوت البري','نفس الشمع في كوباية زجاج تبيّن لونه.',100,20,499,0,'#d9cdb4',1,'زجاج','غطا، كوستر، كارت','8 × 9 سم','فتيل قطن واحد','من يومين لأسبوع',1),
('small','الشمعة الصغيرة','التوت المسكّر','حجم صغير للمكتب أو جنب السرير.',100,20,399,0,'#d98a9b',1,'ريزن','كارت','7 × 6 سم','فتيل قطن واحد','من يومين لأسبوع',1),
('coaster','الكوستر البيضاوي','ديكور','كوستر مصبوب بالإيد بعروق رخام، ينفع لوحده أو تحت الشمعة.',NULL,NULL,149,0,'#9aa39a',1,'كونكريت','كارت','20 × 10 سم','','من يومين لأسبوع',1);
UPDATE shipping_rates SET fee = 60 WHERE governorate IN ('القاهرة','الجيزة');
UPDATE shipping_rates SET fee = 75 WHERE governorate = 'الإسكندرية';
