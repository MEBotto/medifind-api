import { Pharmacy } from '../models/Pharmacy';


const TIME_ZONE = 'America/Argentina/Buenos_Aires';
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',weekday:'short',
});

export function localScheduleParts(instant:Date) {
  const values=Object.fromEntries(formatter.formatToParts(instant).map(p=>[p.type,p.value]));
  const weekdays:Record<string,number>={Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6,Sun:7};
  return {date:values.year+'-'+values.month+'-'+values.day,dayOfWeek:weekdays[values.weekday],time:values.hour+':'+values.minute};
}
export function localParts(instant:Date):{dayOfWeek:number;time:string} {
  const {dayOfWeek,time}=localScheduleParts(instant);
  return {dayOfWeek,time};
}
const minute=(v:string)=>Number(v.slice(0,2))*60+Number(v.slice(3,5));
const shiftDate=(date:string,days:number)=>new Date(Date.parse(date+'T00:00:00Z')+days*DAY).toISOString().slice(0,10);
type Schedule=Pick<Pharmacy,'weeklyHours'|'open24Hours'|'specialHours'>;
type Span=[number,number];
/** An exception owns its entire calendar date, including any overnight carry-in. */
export function dailySpans(p:Schedule,date:string,weekday:number):Span[] {
  const exception=p.specialHours?.find(row=>row.date===date);
  if(exception) return exception.open24Hours?[[0,1440]]:exception.intervals.map(row=>[minute(row.opensAt),minute(row.closesAt)]);
  if(p.open24Hours) return [[0,1440]];
  const previous=weekday===1?7:weekday-1;
  const suppressCarry=p.specialHours?.some(row=>row.date===shiftDate(date,-1));
  const spans:Span[]=[];
  for(const row of p.weeklyHours??[]) {
    const start=minute(row.opensAt),end=minute(row.closesAt);
    if(start===end) continue;
    if(row.dayOfWeek===weekday) spans.push([start,end<start?1440:end]);
    if(!suppressCarry && row.dayOfWeek===previous && end<start && end>0) spans.push([0,end]);
  }
  return spans;
}
export function isRegularlyOpen(p:Schedule,local:ReturnType<typeof localScheduleParts>):boolean {
  const now=minute(local.time);
  return dailySpans(p,local.date,local.dayOfWeek).some(([start,end])=>start<=now&&now<end);
}

export function distanceKm(lat: number, lng: number, otherLat: number, otherLng: number): number {
  const toRad = (degrees: number) => degrees * Math.PI / 180;
  const dLat = toRad(otherLat - lat);
  const dLng = toRad(otherLng - lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat)) * Math.cos(toRad(otherLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Search interval boundaries, not every minute. Argentina uses UTC-03; use the local date
 * and current offset for this bounded horizon, consistent with the duty calendar. */
function nextTransition(p:Schedule,now:Date,target:boolean):string|null {
  if(!p.specialHours?.length && (p.open24Hours || !p.weeklyHours?.length)) return null;
  const local=localScheduleParts(now);
  const midnight=Math.floor(now.getTime()/MINUTE)*MINUTE-minute(local.time)*MINUTE;
  let previous=isRegularlyOpen(p,local);
  // Includes future special dates up to one year, plus the following week.
  for(let day=0;day<=373;day++) {
    const date=shiftDate(local.date,day);
    const weekday=(local.dayOfWeek-1+day)%7+1;
    const spans=dailySpans(p,date,weekday);
    const boundaries=[...new Set([0,...spans.flat()])].filter(n=>n<1440).sort((a,b)=>a-b);
    for(const boundary of boundaries) {
      const instant=midnight+day*DAY+boundary*MINUTE;
      if(instant<=now.getTime()) continue;
      const open=spans.some(([start,end])=>start<=boundary&&boundary<end);
      if(open!==previous && open===target) return new Date(instant).toISOString();
      previous=open;
    }
  }
  return null;
}
export function nextRegularOpening(pharmacy:Pharmacy,now:Date):string|null {
  return nextTransition(pharmacy,now,true);
}
export function nextRegularClosing(pharmacy:Pharmacy,now:Date):string|null {
  return nextTransition(pharmacy,now,false);
}
