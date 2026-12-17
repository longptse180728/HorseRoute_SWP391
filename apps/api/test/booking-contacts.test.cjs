const {test}=require('node:test'),assert=require('node:assert/strict');
require('ts-node').register({project:require('node:path').resolve(__dirname,'../tsconfig.json'),transpileOnly:true});
const {contactSchema}=require('../src/features/customer/customer.validation');
test('booking contacts retain ward and identity fields',()=>{
 const contact={name:'Người nhận',phone:'+84901234567',address:'Trại ngựa',city:'Hà Nội',ward:'Phường Tây Hồ',identityNumber:'012345678901',country:'VN'};
 assert.deepEqual(contactSchema.parse(contact),contact);
 assert.equal(contactSchema.safeParse({...contact,identityNumber:'1'.repeat(31)}).success,false);
 assert.equal(contactSchema.safeParse({...contact,ward:'a'.repeat(101)}).success,false);
});
test('older booking contacts remain readable without the new fields',()=>{
 const parsed=contactSchema.parse({name:'Người gửi',phone:'0901234567',address:'Trại cũ',city:'Hà Nội',country:'VN'});
 assert.equal(parsed.ward,'');assert.equal(parsed.identityNumber,'');
});
test('every Chinese area is shown as "Vietnamese · Chinese" and fits the stored fields',()=>{
 const china=require('../../../packages/shared/src/data/china-locations.json');
 const han=/\p{Script=Han}/u;
 for(const province of china)for(const ward of province.wards){
  for(const part of ward.split(' / ')){
   const [vietnamese,chinese,...rest]=part.split(' · ');
   assert.ok(vietnamese&&!han.test(vietnamese)&&han.test(chinese)&&!rest.length,ward);
  }
  const contact={name:'A',phone:'1',address:'a'.repeat(120),city:province.name,ward,identityNumber:'1',country:'CN'};
  assert.equal(contactSchema.safeParse(contact).success,true,ward);
  assert.ok([contact.address,ward,province.name].join(', ').length<=255,ward);
 }
 assert.ok(china.find(p=>p.name.startsWith('Quảng Đông')).wards.includes('Triệu Khánh · 肇庆市 / Đỉnh Hồ · 鼎湖区'));
});
test('map search keeps only the Chinese part, and old Chinese-only addresses stay the same place',()=>{
 const {nativeName}=require('../src/features/customer/route-distance');
 const {samePlace}=require('../../../packages/shared/src/horse-location');
 assert.equal(nativeName('Triệu Khánh · 肇庆市 / Đỉnh Hồ · 鼎湖区'),'肇庆市, 鼎湖区');
 const at=address=>({country:'CN',address});
 assert.equal(samePlace(at('Trại A, 和平区, Thiên Tân · 天津市'),at('Trại A, Hòa Bình · 和平区, Thiên Tân · 天津市')),true);
 assert.equal(samePlace(at('Trại A, 肇庆市 / 鼎湖区, Quảng Đông · 广东省'),at('Trại A, Triệu Khánh · 肇庆市 / Đỉnh Hồ · 鼎湖区, Quảng Đông · 广东省')),true);
 assert.equal(samePlace(at('Trại A, Hòa Bình · 和平区, Thiên Tân · 天津市'),at('Trại B, Hòa Bình · 和平区, Thiên Tân · 天津市')),false);
 assert.equal(samePlace(at('Trại A, 和平区, Thiên Tân · 天津市'),at('Trại A, 河东区, Thiên Tân · 天津市')),false);
});
