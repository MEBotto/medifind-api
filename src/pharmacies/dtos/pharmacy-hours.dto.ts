import { z } from 'zod';
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const minute = (value: string) => Number(value.slice(0,2))*60 + Number(value.slice(3,5));
const week = 7*1440;
const interval = z.object({dayOfWeek:z.number().int().min(1).max(7),opensAt:time,closesAt:time}).strict()
  .refine(item=>item.opensAt !== item.closesAt,'Use open24Hours for 24h opening');
export const WeeklyHoursSchema = z.array(interval).max(28).superRefine((rows,ctx)=>{
  const spans = rows.flatMap((row,index)=>{
    const start = (row.dayOfWeek-1)*1440 + minute(row.opensAt);
    let end = (row.dayOfWeek-1)*1440 + minute(row.closesAt);
    if(end<start) end+=1440;
    return end>week ? [{start,end:week,index},{start:0,end:end-week,index}] : [{start,end,index}];
  }).sort((a,b)=>a.start-b.start || a.end-b.end);
  for(let i=1;i<spans.length;i++) if(spans[i].start<spans[i-1].end)
    ctx.addIssue({code:'custom',path:[spans[i].index],message:'Opening intervals overlap'});
});
export const PharmacyHoursSchema = z.object({weeklyHours:WeeklyHoursSchema,open24Hours:z.boolean()}).strict();
export type PharmacyHoursDTO = z.infer<typeof PharmacyHoursSchema>;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>{
  const d=new Date(value+'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===value && value >= '1900-01-01';
},'Invalid calendar date');
const specialInterval = z.object({opensAt:time,closesAt:z.union([time,z.literal('24:00')])}).strict()
  .refine(row=>row.opensAt<row.closesAt,'Special intervals must end within the same date');
export const PharmacySpecialHoursSchema = z.object({
  specialHours:z.array(z.object({
    date,open24Hours:z.boolean(),intervals:z.array(specialInterval).max(4),
  }).strict().superRefine((row,ctx)=>{
    if(row.open24Hours && row.intervals.length) ctx.addIssue({code:'custom',path:['intervals'],message:'24h dates cannot contain intervals'});
    const sorted=[...row.intervals].sort((a,b)=>a.opensAt.localeCompare(b.opensAt));
    if(sorted.some((item,i)=>i>0 && item.opensAt<sorted[i-1].closesAt)) ctx.addIssue({code:'custom',path:['intervals'],message:'Opening intervals overlap'});
  })).max(366).refine(rows=>new Set(rows.map(row=>row.date)).size===rows.length,'Duplicate special dates'),
}).strict();
export type PharmacySpecialHoursDTO = z.infer<typeof PharmacySpecialHoursSchema>;
