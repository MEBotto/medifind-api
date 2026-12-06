import { Pharmacy } from '../models/Pharmacy';
import { availabilityDetails } from './availability-details';
import { isRegularlyOpen,localScheduleParts,nextRegularOpening,nextRegularClosing } from './availability';
const p=(fields:Partial<Pharmacy>)=>({weeklyHours:[],specialHours:[],open24Hours:false,...fields} as Pharmacy);
const closed={date:'2026-12-25',open24Hours:false,intervals:[]};
describe('Date-specific availability',()=>{
  it('overrides 24h service and preserves duty priority',()=>{
    const pharmacy=p({open24Hours:true,specialHours:[closed],shift:{id:'duty'} as Pharmacy['shift']});
    const at=new Date('2026-12-25T12:00:00Z');
    expect(availabilityDetails(pharmacy,at).status).toBe('CLOSED');
    expect(availabilityDetails(pharmacy,at,'duty').status).toBe('ON_DUTY');
    expect(nextRegularOpening(pharmacy,at)).toBe('2026-12-26T03:00:00.000Z');
    expect(nextRegularClosing(pharmacy,new Date('2026-12-24T12:00:00Z'))).toBe('2026-12-25T03:00:00.000Z');
  });
  it('suppresses weekly overnight carry from and into an exception',()=>{
    const pharmacy=p({weeklyHours:[{dayOfWeek:4,opensAt:'22:00',closesAt:'02:00'},{dayOfWeek:5,opensAt:'22:00',closesAt:'02:00'}],specialHours:[closed]});
    expect(isRegularlyOpen(pharmacy,localScheduleParts(new Date('2026-12-25T04:00:00Z')))).toBe(false);
    expect(isRegularlyOpen(pharmacy,localScheduleParts(new Date('2026-12-26T04:00:00Z')))).toBe(false);
  });
  it('finds future special opening even with no regular hours',()=>{
    const pharmacy=p({specialHours:[{...closed,intervals:[{opensAt:'09:00',closesAt:'13:00'}]}]});
    expect(nextRegularOpening(pharmacy,new Date('2026-12-01T12:00:00Z'))).toBe('2026-12-25T12:00:00.000Z');
  });
});
