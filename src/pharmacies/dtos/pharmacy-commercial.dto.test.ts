import { PharmacyCommercialSchema } from './pharmacy-commercial.dto';
describe('Commercial profile validation',()=>{
  it('accepts public contact fields and explicit clearing',()=>{
    expect(PharmacyCommercialSchema.parse({name:'  Farmacia Demo  ',description:null,phone:'5493411234567'})).toEqual({name:'Farmacia Demo',description:null,phone:'5493411234567'});
    expect(PharmacyCommercialSchema.safeParse({website:'https://example.test',whatsapp:'5493411234567',commercialEmail:'contact@example.test'}).success).toBe(true);
  });
  it('rejects administrative fields, unsafe links and invalid contact data',()=>{
    for (const body of [{},{idShift:null},{lat:1},{weeklyHours:[]},{logoId:null},{website:'javascript:alert(1)'},{website:'https://user:pass@example.test'},{commercialEmail:'x'},{phone:'0123'},{whatsapp:'+5493411234567'}]) {
      expect(PharmacyCommercialSchema.safeParse(body).success).toBe(false);
    }
  });
});
