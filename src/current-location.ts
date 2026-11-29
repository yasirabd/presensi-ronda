import * as Location from 'expo-location';
import {Platform} from 'react-native';

export async function currentLocation(precise=true):Promise<Pick<Location.LocationObject,'coords'|'timestamp'>>{
  const denied='Izinkan akses lokasi di pengaturan perangkat, lalu coba lagi.';
  const unavailable='Lokasi belum terbaca. Periksa GPS atau coba di tempat terbuka.';
  if(Platform.OS==='web'){
    if(!navigator.geolocation)throw new Error(unavailable);
    return new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(
      position=>resolve({timestamp:position.timestamp,coords:{
        latitude:position.coords.latitude,longitude:position.coords.longitude,accuracy:position.coords.accuracy,
        altitude:position.coords.altitude,altitudeAccuracy:position.coords.altitudeAccuracy,
        heading:position.coords.heading,speed:position.coords.speed,
      }}),
      error=>reject(new Error(error.code===1?denied:unavailable)),
      {enableHighAccuracy:precise,timeout:15000,maximumAge:precise?0:60000}
    ));
  }
  if(!(await Location.requestForegroundPermissionsAsync()).granted)throw new Error(denied);
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error(unavailable)),15000);
    Location.getCurrentPositionAsync({accuracy:precise?Location.Accuracy.High:Location.Accuracy.Balanced})
      .then(resolve,()=>reject(new Error(unavailable))).finally(()=>clearTimeout(timer));
  });
}
