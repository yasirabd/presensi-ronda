import {db} from './client';
import {useEffect,useState} from 'react';

const offsets:Record<string,number>={'Asia/Jakarta':7,'Asia/Pontianak':7,'Asia/Makassar':8,'Asia/Jayapura':9};
export async function zoneAt(latitude:number,longitude:number):Promise<string|null>{
  const {data,error}=await db.rpc('ronda_zone_at',{lat:latitude,lon:longitude});
  if(error)throw new Error('Zona waktu belum dapat diperiksa. Coba lagi.');
  return data;
}
export function zoneLabel(zone:string){return ({7:'WIB',8:'WITA',9:'WIT'} as Record<number,string>)[offsets[zone]]||zone}
export function localDay(date:Date,zone:string){return date.toLocaleDateString('sv-SE',{timeZone:zone})}
export function displayTime(value:string,zone:string){
  return new Date(value).toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:zone})+' '+zoneLabel(zone);
}
export function useClock(){
  const [now,setNow]=useState(()=>new Date());
  useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),15000);return ()=>clearInterval(timer)},[]);
  return now;
}
export function periodBounds(date:string,monthly:boolean,zone:string){
  const [year,month,day]=date.split('-').map(Number);
  const offset=offsets[zone]*3600000;
  const start=new Date(Date.UTC(year,month-1,monthly?1:day)-offset);
  const end=monthly?new Date(Date.UTC(year,month,1)-offset):new Date(start.getTime()+86400000);
  return {period_start:start.toISOString(),period_end:end.toISOString()};
}
