import { useOwl } from './ui';
import {useCallback,useState} from 'react';
import {Platform,View} from 'react-native';
import {router,useLocalSearchParams} from 'expo-router';
import {localDay,zoneLabel,displayTime,periodBounds,useClock} from './local-time';
import {db} from './client';
import {Body,Button,Card,Field,Title} from './ui';
import {statusPresensi,checked,Choices,type Member,LoadState,useRead,useWork} from './manager-common';

type Row={id:string;recorded_at:string|null;post:string;starts_at:string;ends_at:string;resident_name:string|null;change_id:string|null;reason:string|null;status:string};
const resident=(row:Row)=>row.resident_name||'Nama belum diisi';
function csvCell(value:string) {
  const safe=/^\s*[=+@-]|^[\t\r\n]/.test(value)?"'"+value:value;
  return '"'+safe.replace(/"/g,'""')+'"';
}

async function exportReport(rows:Row[],filename:string,zone:string){
  const lines=[['Warga','Pos','Mulai ('+zoneLabel(zone)+')','Selesai ('+zoneLabel(zone)+')','Waktu tercatat ('+zoneLabel(zone)+')','Status'],
    ...rows.map(r=>[resident(r),r.post,displayTime(r.starts_at,zone),displayTime(r.ends_at,zone),r.recorded_at?displayTime(r.recorded_at,zone):'',statusPresensi(r.status)])];
  const csv='\uFEFF'+lines.map(line=>line.map(csvCell).join(',')).join('\r\n');
  if(Platform.OS==='web'){
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=url;link.download=filename;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    return;
  }
  const [fs,sharing]=await Promise.all([import('expo-file-system/legacy'),import('expo-sharing')]);
  if(!fs.cacheDirectory||!(await sharing.isAvailableAsync()))throw new Error('Berbagi berkas belum tersedia pada perangkat ini.');
  const uri=fs.cacheDirectory+filename;
  await fs.writeAsStringAsync(uri,csv);
  try {await sharing.shareAsync(uri,{mimeType:'text/csv',UTI:'public.comma-separated-values-text',dialogTitle:'Bagikan rekap presensi'})}
  finally {await fs.deleteAsync(uri,{idempotent:true})}
}

function RecordRow({rt,row,changed,zone,initialOpen}:{initialOpen:boolean;zone:string;rt:string;row:Row;changed:()=>void}) {
  const theme = useOwl();
  const [open,setOpen]=useState(initialOpen);
  const [status,setStatus]=useState(row.status==='Tidak hadir'?'Tidak hadir':'Hadir manual');
  const [reason,setReason]=useState('');
  const work=useWork();
  return <View style={{gap:8,paddingVertical:8,borderTopWidth:1,borderTopColor:theme.border}}>
    <Title>{resident(row)}</Title><Body>{statusPresensi(row.status)} · {row.post} · {displayTime(row.recorded_at||row.starts_at,zone)}</Body>
    <Button secondary label={open?'Tutup catatan':'Lihat catatan'} onPress={()=>setOpen(!open)}/>
    {open&&<>
      {row.reason&&<Body>Alasan terakhir · {row.reason}</Body>}
      {Date.parse(row.starts_at)<=Date.now()&&<>
        <Choices items={Date.parse(row.ends_at)<=Date.now()?['Hadir manual','Tidak hadir']:['Hadir manual']} value={status} select={setStatus}/>
        <Field label="Alasan pencatatan atau koreksi" value={reason} onChangeText={setReason}/>
        <Button label="Simpan presensi" disabled={work.busy||!reason.trim()||reason.trim().length>500} onPress={()=>work.run(async()=>{
          checked(await db.rpc('record_attendance',{target:rt,shift_key:row.id,attended:status==='Hadir manual',explanation:reason.trim(),previous_id:row.change_id}));
          setReason('');changed();
        },'Catatan presensi tersimpan.')}/>
      </>}
    </>}
    {work.message&&<Body>{work.message}</Body>}
  </View>;
}

function ManualEntry({rt,day,zone,post,members,saved}:{rt:string;day:string;zone:string;post:string;members:Member[];saved:(existing:boolean,who:string,shift:string)=>void}){
  const [open,setOpen]=useState(false);
  const [selected,setSelected]=useState<Member|null>(null);
  const [query,setQuery]=useState('');
  const [reason,setReason]=useState('');
  const work=useWork();
  if(!open)return <Button icon="person-add-outline" label="Catat kehadiran warga" onPress={()=>setOpen(true)}/>;
  const matches=members.filter(m=>(m.resident_name||m.email).toLowerCase().includes(query.toLowerCase()));
  return <Card><Title>Catat kehadiran hari ini</Title>
    <Body>{post} · {day} · {zoneLabel(zone)}</Body>
    {selected ? <Button secondary label={'Ganti warga · '+(selected.resident_name||selected.email)} onPress={()=>setSelected(null)}/> : <>
      <Field label="Cari warga yang hadir" value={query} onChangeText={setQuery}/>
      {matches.slice(0,12).map(m=><Button secondary key={m.user_id} label={m.resident_name||m.email} onPress={()=>setSelected(m)}/>)}
      {matches.length>12 && <Body>Ketik nama untuk mempersempit pilihan.</Body>}
      {!matches.length && <Body>Warga tidak ditemukan.</Body>}
    </>}
    {selected && <><Field multiline label="Alasan pencatatan manual" value={reason} onChangeText={setReason}/>
      <Button label="Simpan kehadiran" disabled={work.busy||!reason.trim()||reason.trim().length>500} onPress={()=>work.run(async()=>{
        const result=checked(await db.rpc('mark_walk_in_present',{target:rt,member:selected.user_id,expected_day:day,explanation:reason.trim()}));
        saved(result.existing,selected.resident_name||selected.email,result.shift);
        setOpen(false);setSelected(null);setQuery('');setReason('');
      })}/></>}
    {!!work.message && <Body>{work.message}</Body>}
    <Button quiet label="Batal" disabled={work.busy} onPress={()=>{setOpen(false);setSelected(null);setQuery('');setReason('')}}/>
  </Card>;
}

function ReportPeriod({rt,date,monthly,search,zone,revision,clear,focus}:{focus:string;rt:string;date:string;monthly:boolean;search:string;zone:string;revision:number;clear:()=>void}){
  const load=useCallback(async()=>checked(await db.rpc('attendance_report',{
    target:rt,...periodBounds(date,monthly,zone)
  })) as Row[],[rt,date,monthly,zone]);
  const state=useRead(load,revision);
  const work=useWork();
  if(state.error||!state.data)return <LoadState {...state}/>;
  const visible=state.data.filter(r=>resident(r).toLocaleLowerCase('id').includes(search.trim().toLocaleLowerCase('id')));
  if(!visible.length)return search.trim()?<><Body>Nama warga tidak ditemukan pada periode ini.</Body><Button quiet label="Hapus pencarian" onPress={clear}/></>:
    <Body>{monthly?'Belum ada presensi bulan ini.':'Belum ada presensi hari ini.'}</Body>;
  return <>
    <Button secondary label={Platform.OS==='web'?'Unduh rekap CSV':'Bagikan rekap CSV'} onPress={()=>work.run(()=>exportReport(visible,'ronda-'+rt+'-'+date+'.csv',zone))}/>
    {!!work.message&&<Body>{work.message}</Body>}
    <Button quiet label="Muat ulang rekap" onPress={state.reload}/>
    {visible.map(row=><RecordRow initialOpen={row.id===focus} key={row.id} rt={rt} row={row} zone={zone} changed={state.reload}/>)}
  </>;
}

const months=Array.from({length:12},(_,i)=>new Date(Date.UTC(2024,i,1)).toLocaleDateString('id-ID',{month:'long',timeZone:'UTC'}));
function MonthPicker({value,change}:{value:string;change:(month:string)=>void}){
  const [open,setOpen]=useState(false);
  const [year,setYear]=useState(Number(value.slice(0,4)));
  const label=months[Number(value.slice(5))-1]+' '+value.slice(0,4);
  return <><Button secondary label={label} icon="calendar-outline" onPress={()=>{setYear(Number(value.slice(0,4)));setOpen(!open)}}/>
    {open && <><Body>Pilih bulan · {year}</Body>
      <View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>
        <Button secondary label={'Tahun '+(year-1)} onPress={()=>setYear(year-1)}/>
        <Button secondary label={'Tahun '+(year+1)} onPress={()=>setYear(year+1)}/>
      </View>
      <View style={{flexDirection:'row',gap:6,flexWrap:'wrap'}}>{months.map((name,index)=>{
        const key=year+'-'+String(index+1).padStart(2,'0');
        return <Button key={name} secondary={key!==value} selected={key===value} label={name} onPress={()=>{change(key);setOpen(false)}}/>;
      })}</View></>}
  </>;
}
export function ManagerReport({rt,zone,post,members}:{rt:string;zone:string;post:string;members:Member[]}){
  const params=useLocalSearchParams<{periode?:string;bulan?:string}>();
  const monthly=params.periode==='bulanan';
  const day=localDay(useClock(),zone);
  const month=params.bulan && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(params.bulan)?params.bulan:day.slice(0,7);
  const [search,setSearch]=useState('');
  const [focus,setFocus]=useState('');
  const [notice,setNotice]=useState('');
  const [revision,bump]=useState(0);
  return <Card><Title>Rekap kehadiran</Title>
    <ManualEntry rt={rt} day={day} zone={zone} post={post} members={members} saved={(existing,who,shift)=>{
      setNotice(existing?'Catatan '+who+' sudah ada. Buka catatan untuk melihat atau mengoreksinya.':'Kehadiran '+who+' tersimpan.');
      router.setParams({periode:'hari-ini'});setSearch('');setFocus(existing?shift:'');bump(n=>n+1);
    }}/>
    {!!notice && <Body>{notice}</Body>}
    <Choices items={['Hari ini','Bulanan']} value={monthly?'Bulanan':'Hari ini'} select={v=>router.setParams({periode:v==='Bulanan'?'bulanan':'hari-ini',bulan:month})}/>
    {monthly && <MonthPicker value={month} change={bulan=>router.setParams({bulan})}/>}
    <Field label="Cari nama warga" value={search} onChangeText={setSearch}/>
    <ReportPeriod focus={focus} rt={rt} zone={zone} date={monthly?month:day} monthly={monthly} search={search} revision={revision} clear={()=>setSearch('')}/>
  </Card>;
}
