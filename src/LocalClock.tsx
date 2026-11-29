import {useEffect,useState} from 'react';
import * as Location from 'expo-location';
import {Body,Button} from './ui';
import {useWork} from './manager-common';
import {currentLocation} from './current-location';
import {useClock,zoneAt,zoneLabel} from './local-time';

// Cache only the time zone briefly as the user moves between application tabs.
let recent:{zone:string;at:number}|undefined;
async function readZone(){
  const position=await currentLocation(false);
  const zone=await zoneAt(position.coords.latitude,position.coords.longitude);
  if(!zone)throw new Error('Zona Indonesia belum dikenali di lokasi ini.');
  recent={zone,at:Date.now()};
  return zone;
}
export function LocalClock({rtZone}:{rtZone:string}){
  const now=useClock();
  const [zone,setZone]=useState<string|null>(null);
  const work=useWork();
  useEffect(()=>{
    let active=true;
    async function restore(){
      if(!(await Location.getForegroundPermissionsAsync()).granted)return;
      const current=recent && Date.now()-recent.at<300000 ? recent.zone : await readZone();
      if(active)setZone(current);
    }
    void restore().catch(()=>{});
    return ()=>{active=false};
  },[]);
  const display=zone||rtZone;
  const time=now.toLocaleTimeString('id-ID',{timeZone:display,hour:'2-digit',minute:'2-digit'});
  return <>
    <Body>{zone?'Waktu di lokasi Anda':'Waktu pos'} · {time} {zoneLabel(display)}</Body>
    {zone && zone!==rtZone && <Body>Hari presensi mengikuti pos · {zoneLabel(rtZone)}</Body>}
    {!zone && <Button quiet label={work.busy?'Membaca lokasi…':'Gunakan waktu lokasi saya'} disabled={work.busy} onPress={()=>work.run(async()=>{
      setZone(await readZone());
    })}/>}
    {!!work.message && <Body>{work.message}</Body>}
  </>;
}
