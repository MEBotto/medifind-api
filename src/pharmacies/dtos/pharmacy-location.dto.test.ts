import { PharmacyLocationSchema } from './pharmacy-location.dto';
import { PharmacyHoursSchema, PharmacySpecialHoursSchema } from './pharmacy-hours.dto';
describe('Pharmacy location and schedules',()=>{
  it('requires coordinate pairs and protects administrative fields',()=>{
    expect(PharmacyLocationSchema.safeParse({address:'Calle 123',lat:-33.1,lng:-60.3}).success).toBe(true);
    expect(PharmacyLocationSchema.safeParse({address:'Calle 123',lat:null,lng:null}).success).toBe(true);
    for(const data of [{address:'Calle 123',lat:null,lng:1},{address:'Calle 123',lat:91,lng:1},{address:'Calle 123',lat:1,lng:181},{address:'Calle 123',lat:1,lng:1,idShift:null}]) expect(PharmacyLocationSchema.safeParse(data).success).toBe(false);
  });
  it('rejects overlapping weekly intervals across Sunday/Monday',()=>{
    expect(PharmacyHoursSchema.safeParse({open24Hours:false,weeklyHours:[{dayOfWeek:7,opensAt:'22:00',closesAt:'02:00'},{dayOfWeek:1,opensAt:'01:00',closesAt:'03:00'}]}).success).toBe(false);
  });
  it('validates actual dates, uniqueness and special interval boundaries',()=>{
    const closed={date:'2026-12-25',open24Hours:false,intervals:[]};
    expect(PharmacySpecialHoursSchema.safeParse({specialHours:[closed]}).success).toBe(true);
    expect(PharmacySpecialHoursSchema.safeParse({specialHours:[closed,closed]}).success).toBe(false);
    expect(PharmacySpecialHoursSchema.safeParse({specialHours:[{...closed,date:'2026-02-30'}]}).success).toBe(false);
    expect(PharmacySpecialHoursSchema.safeParse({specialHours:[{...closed,intervals:[{opensAt:'22:00',closesAt:'24:00'}]}]}).success).toBe(true);
    expect(PharmacySpecialHoursSchema.safeParse({specialHours:[{...closed,intervals:[{opensAt:'22:00',closesAt:'02:00'}]}]}).success).toBe(false);
  });
});
