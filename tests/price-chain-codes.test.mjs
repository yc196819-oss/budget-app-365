// A chain's own codes for loose produce ("7290000000120") mean another thing
// at each chain: kept under a code of that chain alone (2026-12-18, Rami
// Levy's kiwi was filed under another chain's "tomatoes for cooking").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chainCode, chainNo, isOwnCode } = require('../server/chainCode.js');
const { parsePriceFile, CHAINS } = require('../server/pricefiles.js');
const { parsePromoFile } = require('../server/promos.js');
const { catalogRows } = require('../server/prices.js');

const item = (code, name, price) => '<Item><ItemCode>' + code + '</ItemCode><ItemName>' + name + '</ItemName><ItemPrice>' + price + '</ItemPrice><UnitOfMeasure>קילוגרם</UnitOfMeasure><Quantity>1</Quantity></Item>';

test('only the shared produce codes are a chain\'s own', () => {
  assert.equal(isOwnCode('7290000000120'), true);
  assert.equal(isOwnCode('7290000068190'), false); // a real product
  assert.equal(isOwnCode('7290004131074'), false);
  assert.equal(chainCode('7290004131074', 'rami-levy'), '7290004131074');
});

test('the same produce code is two products at two chains, and one at a chain and its online shop', () => {
  const a = chainCode('7290000000120', 'rami-levy');
  const b = chainCode('7290000000120', 'osher-ad');
  assert.notEqual(a, b);
  assert.equal(chainCode('7290000000120', 'rami-levy-online'), a);
  assert.match(a, /^98\d{12}$/); // 14 digits: fits where a barcode does
  assert.ok(a.endsWith('00000120'));
});

test('every chain read at night has a number of its own', () => {
  const keys = [...new Set(CHAINS.map((c) => c.key.replace(/-online$/, '')))];
  assert.equal(new Set(keys.map(chainNo)).size, keys.length);
});

test('a price file keeps each chain\'s kiwi and tomato apart, real barcodes as they are', () => {
  const rl = parsePriceFile('<Items>' + item('7290000000120', 'קיווי', 16.9) + item('7290004131074', 'חלב 3%', 7.1) + '</Items>', { key: 'rami-levy', name: 'רמי לוי' });
  const other = parsePriceFile('<Items>' + item('7290000000120', 'עגבניות לבישול', 12.9) + '</Items>', { key: 'osher-ad', name: 'אושר עד' });
  assert.notEqual(rl[0].barcode, other[0].barcode);
  assert.equal(rl[1].barcode, '7290004131074');
  const { products } = catalogRows([...rl, ...other]);
  const names = Object.fromEntries(products.map((p) => [p.barcode, p.name]));
  assert.equal(names[rl[0].barcode], 'קיווי');
  assert.equal(names[other[0].barcode], 'עגבניות לבישול');
});

test('a deal on a chain\'s own produce code is that chain\'s product', () => {
  const xml = '<Promotions><Promotion><PromotionID>1</PromotionID><PromotionDescription>קיווי ב-12.90</PromotionDescription><PromotionItems><PromotionItem><ItemCode>7290000000120</ItemCode></PromotionItem></PromotionItems><MinQty>1</MinQty><DiscountedPrice>12.9</DiscountedPrice></Promotion></Promotions>';
  assert.equal(parsePromoFile(xml, 'rami-levy')[0].items[0].barcode, chainCode('7290000000120', 'rami-levy'));
  // (No chain given: as printed, as before.)
  assert.equal(parsePromoFile(xml)[0].items[0].barcode, '7290000000120');
});

test('prices from the price service are kept the same way', () => {
  const { products, offers } = catalogRows([{ barcode: '7290000000120', itemName: 'קיווי', price: 16.9, chainKey: 'rami-levy' }]);
  assert.equal(products[0].barcode, chainCode('7290000000120', 'rami-levy'));
  assert.equal(offers[0].barcode, products[0].barcode);
});

test('a receipt\'s produce code is asked as its chain\'s own first, the app numbering chains as the server does', async () => {
  const { barcodeForms, chainNo: appNo } = await import('../public/app/src/domain/receipts.js');
  for (const c of CHAINS) assert.equal(appNo(c.key), chainNo(c.key));
  assert.deepEqual(barcodeForms('7290000000120', 'rami-levy'), [chainCode('7290000000120', 'rami-levy'), '7290000000120']);
  assert.deepEqual(barcodeForms('0120', 'rami-levy'), [chainCode('7290000000120', 'rami-levy'), '0120', '7290000000120']);
  assert.deepEqual(barcodeForms('7290004131074', 'rami-levy'), ['7290004131074']);
  assert.deepEqual(barcodeForms('7290000000120'), ['7290000000120']);
});
