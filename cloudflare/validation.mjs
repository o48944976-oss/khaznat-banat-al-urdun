import {Buffer} from 'node:buffer';
class HttpError extends Error{constructor(status,message){super(message);this.status=status}}
function fail(status,message){throw new HttpError(status,message)}
function str(value,label,min,max){if(typeof value!=='string'||value.trim().length<min||value.trim().length>max)fail(400,label+' غير صالح ('+min+'–'+max+' حرف)');return value.trim()}
function id(x){const n=Number(x);if(!Number.isSafeInteger(n)||n<1)fail(400,'معرف غير صالح');return n}
function phone(x){let v=str(x,'رقم الهاتف',10,20).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[\s()-]/g,'');if(v.startsWith('00962'))v='0'+v.slice(5);else if(v.startsWith('+962'))v='0'+v.slice(4);else if(v.startsWith('962'))v='0'+v.slice(3);if(!/^07\d{8}$/.test(v))fail(400,'أدخل رقم هاتف أردني من 10 أرقام يبدأ بـ 07');return v}
function jordanPhone(x){const v=phone(x);if(!/^07[789]\d{7}$/.test(v))fail(400,'أدخل رقم موبايل أردني يبدأ بـ 077 أو 078 أو 079');return v}
function email(x){if(!x)return null;const v=str(x,'البريد الإلكتروني',3,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))fail(400,'البريد الإلكتروني غير صالح');return v}
function password(x){if(typeof x!=='string'||x.length<10||x.length>128)fail(400,'كلمة المرور يجب أن تكون من 10 إلى 128 حرفاً');return x}
const categories=['فساتين','بلوزات وقمصان','بناطيل وتنانير','جاكيتات ومعاطف','أحذية','حقائب وإكسسوارات','ملابس أطفال','عطور','عبايات وجلابيب','أخرى'];
const conditions=['جديدة','شبه جديدة','جيدة','مستعملة'];
function reasonable(w,h){return w>0&&h>0&&w<=10000&&h<=10000&&w*h<=40000000}
function imageMime(buf){
 if(buf.length>=45&&buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&buf.toString('ascii',12,16)==='IHDR'){
  if(buf.readUInt32BE(8)!==13||!reasonable(buf.readUInt32BE(16),buf.readUInt32BE(20)))return null;
  // Verify chunk boundaries and presence of real image data and an end marker.
  let i=8,hasData=false;
  while(i+12<=buf.length){const n=buf.readUInt32BE(i),type=buf.toString('ascii',i+4,i+8);if(n>buf.length-i-12)return null;if(type==='IDAT'&&n>0)hasData=true;i+=n+12;if(type==='IEND')return n===0&&hasData&&i===buf.length?'image/png':null}
  return null;
 }
 if(buf.length>=16&&buf[0]===255&&buf[1]===216&&buf[2]===255&&buf[buf.length-2]===255&&buf[buf.length-1]===217){
  let p=2;
  while(p+4<buf.length&&buf[p]===255){
   while(buf[p]===255)p++;const type=buf[p++];
   if(type===0xda||type===0xd9)break;
   if(type===0x01||(type>=0xd0&&type<=0xd7))continue;
   if(p+2>buf.length)break;const n=buf.readUInt16BE(p);if(n<2||p+n>buf.length)break;
   if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(type)&&n>=8)return reasonable(buf.readUInt16BE(p+5),buf.readUInt16BE(p+3))?'image/jpeg':null;
   p+=n;
  }
  return null;
 }
 if(buf.length>=30&&buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP'&&buf.readUInt32LE(4)+8===buf.length){
  const type=buf.toString('ascii',12,16);let w=0,h=0;
  if(type==='VP8X'&&buf.readUInt32LE(16)===10){w=1+buf.readUIntLE(24,3);h=1+buf.readUIntLE(27,3)}
  else if(type==='VP8L'&&buf[20]===0x2f){const bits=buf.readUInt32LE(21);w=1+(bits&0x3fff);h=1+((bits>>>14)&0x3fff)}
  else if(type==='VP8 '&&buf[23]===0x9d&&buf[24]===1&&buf[25]===0x2a){w=buf.readUInt16LE(26)&0x3fff;h=buf.readUInt16LE(28)&0x3fff}
  return reasonable(w,h)?'image/webp':null;
 }
 return null;
}
function images(input,required=true){
 if(input===undefined&&!required)return undefined;
 if(!Array.isArray(input)||input.length<1||input.length>4)fail(400,'اختاري من صورة واحدة إلى 4 صور');
 return input.map(x=>{if(typeof x!=='string'||x.length>1400000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(x))fail(400,'صيغة الصورة غير مدعومة أو حجمها كبير');
 const b=Buffer.from(x.split(',')[1],'base64');const mime=imageMime(b);
 if(!mime||b.length>1024*1024||!x.startsWith('data:'+mime+';'))fail(400,'الصورة غير صالحة أو تتجاوز 1MB');
 return {mime,content:b};
 });
}
function listing(b,allowed=categories){
 const price=String(b.price??'');
 if(!/^\d{1,6}(\.\d{1,3})?$/.test(price)||Number(price)>100000)fail(400,'أدخل سعراً صالحاً بالدينار');
 if(!allowed.includes(b.category)||!conditions.includes(b.condition))fail(400,'اختاري القسم وحالة القطعة');
 return [str(b.title,'العنوان',2,90),str(b.description??'','الوصف',0,1500),Math.round(Number(price)*1000),str(b.location,'المدينة',2,80),b.category,str(b.size??'','المقاس',0,40),b.condition];
}
export const validation={HttpError,fail,str,id,phone,jordanPhone,email,password,categories,conditions,imageMime,images,listing};
