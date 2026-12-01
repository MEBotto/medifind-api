import 'reflect-metadata';
import bcrypt from 'bcrypt';
import AppDataSource from '@/data-source';
import { DEFAULT_ROLES } from '@/roles/constants/role-codes';
import { Role } from '@/roles/models/Role';
import { Shift } from '@/shifts/models/Shift';
import { Pharmacy } from '@/pharmacies/models/Pharmacy';
import { Category } from '@/products/models/Category';
import { Laboratory } from '@/products/models/Laboratory';
import { CatalogProduct } from '@/products/models/CatalogProduct';
import { PharmacyProduct } from '@/products/models/PharmacyProduct';
import { User } from '@/users/models/User';
import { Person } from '@/customers/models/Person';
import { Customer } from '@/customers/models/Customer';
import { MedicalInsurance } from '@/customers/models/MedicalInsurance';
import { InsurancePlan } from '@/customers/models/InsurancePlan';
import { FavouritePharmacy } from '@/users/models/FavouritePharmacy';
import { Order, OrderState } from '@/orders/models/Order';
import { OrderItem } from '@/orders/models/OrderItem';

const categories = ['Medicamentos', 'Cuidado personal', 'Vitaminas', 'Dermocosmética', 'Primeros auxilios'];
const labs = ['Laboratorio Demo A', 'Laboratorio Demo B', 'Laboratorio Demo C', 'Laboratorio Demo D'];
// Fictional fixtures, not clinical recommendations or real market prices.
const products: Array<[string, number, string, string, number, number, number]> = [
  ['Paracetamol', 500, 'mg', '10 comprimidos', 0, 0, 4500],
  ['Ibuprofeno', 400, 'mg', '10 comprimidos', 0, 1, 6000],
  ['Vitamina C', 1000, 'mg', '10 comprimidos efervescentes', 2, 2, 8500],
  ['Vitamina D3', 1000, 'UI', '30 cápsulas', 2, 3, 16000],
  ['Crema hidratante', 250, 'ml', 'Frasco', 3, 2, 12000],
  ['Protector solar FPS 50', 100, 'ml', 'Frasco', 3, 2, 18500],
  ['Alcohol en gel', 250, 'ml', 'Frasco', 1, 3, 3500],
  ['Agua oxigenada', 100, 'ml', 'Frasco', 4, 0, 2800],
  ['Solución fisiológica', 500, 'ml', 'Frasco', 4, 1, 4200],
  ['Loratadina', 10, 'mg', '10 comprimidos', 0, 0, 7200],
  ['Omeprazol', 20, 'mg', '14 cápsulas', 0, 1, 9500],
  ['Amoxicilina', 500, 'mg', '16 cápsulas', 0, 3, 15000],
  ['Jabón neutro', 100, 'g', 'Unidad', 1, 2, 2400],
  ['Shampoo suave', 400, 'ml', 'Frasco', 1, 2, 8900],
  ['Magnesio', 200, 'mg', '30 comprimidos', 2, 3, 13000],
  ['Zinc', 15, 'mg', '30 comprimidos', 2, 0, 11000],
  ['Gel de aloe', 200, 'ml', 'Frasco', 3, 2, 7800],
  ['Gasas estériles', 10, 'un', 'Paquete', 4, 1, 3200],
  ['Vendas', 1, 'un', 'Unidad', 4, 3, 2100],
  ['Bálsamo labial', 5, 'g', 'Unidad', 1, 2, 3900],
];
const fixtureId = (n: number) => 'de000000-0000-4000-8000-' + String(n).padStart(12, '0');

async function main(): Promise<void> {
  const password = process.env.DEMO_SEED_PASSWORD;
  if (process.env.NODE_ENV !== 'development' || process.env.ALLOW_DEMO_SEED !== 'true' ||
      !process.env.DB_DATABASE || process.env.DEMO_SEED_DATABASE !== process.env.DB_DATABASE ||
      !password || password.length < 12) {
    throw new Error('Use NODE_ENV=development, ALLOW_DEMO_SEED=true, DEMO_SEED_DATABASE matching DB_DATABASE, and DEMO_SEED_PASSWORD (12+ characters) on an isolated development database');
  }
  await AppDataSource.initialize();
  try {
    const hash = await bcrypt.hash(password, 12);
    await AppDataSource.transaction(async manager => {
      await manager.query('SELECT pg_advisory_xact_lock(783004219)');
      const roles = manager.getRepository(Role);
      const roleMap = new Map<string, Role>();
      for (const role of DEFAULT_ROLES) {
        roleMap.set(role.code, await roles.findOneBy({ code: role.code }) ?? await roles.save(roles.create(role)));
      }
      const categoryRepo = manager.getRepository(Category);
      const categoryRows = [];
      for (const name of categories) categoryRows.push(await categoryRepo.findOneBy({ name }) ?? await categoryRepo.save(categoryRepo.create({ name })));
      const labRepo = manager.getRepository(Laboratory);
      const labRows = [];
      for (const name of labs) labRows.push(await labRepo.findOneBy({ name }) ?? await labRepo.save(labRepo.create({ name })));
      const shiftRepo = manager.getRepository(Shift);
      const pharmacyRepo = manager.getRepository(Pharmacy);
      const pharmacies = [];
      for (let i = 0; i < 12; i++) {
        const code = String.fromCharCode(65 + i);
        const shift = await shiftRepo.findOneBy({ code }) ?? await shiftRepo.save(shiftRepo.create({ code, name: 'Grupo ' + code }));
        const name = 'MediFind Demo ' + code;
        const existing = await pharmacyRepo.findOneBy({ name });
        pharmacies.push(existing ?? await pharmacyRepo.save(pharmacyRepo.create({
          name, shift, adress: 'Dirección ficticia ' + code + ' - San Nicolás',
          lat: -33.334 + i * 0.002, lng: -60.225 + i * 0.002,
          open24Hours: i === 11,
          weeklyHours: i === 11 ? [] : [1, 2, 3, 4, 5, 6].flatMap(dayOfWeek => [
            { dayOfWeek, opensAt: '09:00', closesAt: '13:00' },
            { dayOfWeek, opensAt: '16:00', closesAt: '20:00' },
          ]),
        })));
      }
      const catalog = manager.getRepository(CatalogProduct);
      const inventory = manager.getRepository(PharmacyProduct);
      const listings: PharmacyProduct[] = [];
      for (const [i, [name, dose, unit, presentation, category, lab, price]] of products.entries()) {
        const id = fixtureId(100 + i);
        const product = await catalog.findOneBy({ id }) ?? await catalog.save(catalog.create({
          id, name, dose, unit, presentation, description: 'Producto de demostración. No constituye una recomendación médica.',
          barcode: 'DEMO-' + String(i + 1).padStart(4, '0'), category: categoryRows[category], laboratory: labRows[lab],
        }));
        for (let j = 0; j < 5; j++) {
          const pharmacy = pharmacies[(i + j * 2) % pharmacies.length];
          const existing = await inventory.findOneBy({ product: { id }, pharmacy: { id: pharmacy.id } });
          listings.push(existing ?? await inventory.save(inventory.create({
            product, pharmacy, active: j !== 4 || i % 3 !== 0,
            quantity: j === 3 ? 0 : 10 + (i + j) % 25,
            price: j === 2 && i % 4 === 0 ? null : (price + j * 250).toFixed(2),
          })));
        }
      }
      const insuranceRepo = manager.getRepository(MedicalInsurance);
      const insurance = await insuranceRepo.findOneBy({ id: fixtureId(300) }) ?? await insuranceRepo.save(insuranceRepo.create({ id: fixtureId(300), description: 'Cobertura Demo' }));
      const planRepo = manager.getRepository(InsurancePlan);
      const plan = await planRepo.findOneBy({ id: fixtureId(301) }) ?? await planRepo.save(planRepo.create({ id: fixtureId(301), description: 'Plan Demo', active: true, medicalInsurance: insurance }));
      const users = manager.getRepository(User);
      const people = manager.getRepository(Person);
      const customers = manager.getRepository(Customer);
      const favorites = manager.getRepository(FavouritePharmacy);
      const accounts = [
        { username: 'demo_admin', role: 'ADMIN', pharmacy: null },
        { username: 'demo_farmaceutico', role: 'PHARMACIST', pharmacy: pharmacies[0] },
        { username: 'demo_farmaceutico2', role: 'PHARMACIST', pharmacy: pharmacies[1] },
        { username: 'demo_cliente', role: 'CUSTOMER', pharmacy: null },
        { username: 'demo_cliente2', role: 'CUSTOMER', pharmacy: null },
      ];
      for (const [i, account] of accounts.entries()) {
        const id = fixtureId(400 + i);
        const email = account.username + '@example.invalid';
        let user = await users.findOneBy({ id });
        if (!user) {
          if (await users.findOne({ where: [{ username: account.username }, { email }] })) {
            throw new Error('Demo account name already belongs to another user: ' + account.username);
          }
          const personId = fixtureId(500 + i);
          const person = await people.findOneBy({ id: personId }) ?? await people.save(people.create({ id: personId, name: 'Demo', surname: account.username }));
          user = await users.save(users.create({ id, username: account.username, email, password: hash,
            role: roleMap.get(account.role)!, pharmacy: account.pharmacy, person }));
        }
        if (account.role !== 'CUSTOMER') continue;
        const customer = await customers.findOneBy({ user: { id } }) ?? await customers.save(customers.create({
          user, person: { id: fixtureId(500 + i) }, insurancePlan: plan,
        }));
        for (const pharmacy of pharmacies.slice(0, 3)) {
          if (!await favorites.findOneBy({ user: { id }, pharmacy: { id: pharmacy.id } })) {
            await favorites.save(favorites.create({ user, pharmacy, active: true }));
          }
        }
        const orders = manager.getRepository(Order);
        const items = manager.getRepository(OrderItem);
        // Historical delivered fixtures only: no live reservations or inventory mutation.
        for (let j = 0; j < 3; j++) {
          const orderId = fixtureId(600 + i * 10 + j);
          if (await orders.findOneBy({ id: orderId })) continue;
          const listing = listings[j * 5];
          const order = await orders.save(orders.create({ id: orderId, customer, pharmacy: listing.pharmacy,
            state: OrderState.DELIVERED, checkoutTotal: listing.price, estimatedKnownSubtotal: listing.price ?? '0.00',
            hasUnknownPrice: listing.price === null }));
          await items.save(items.create({ order, listing, amount: 1, unitPrice: listing.price, productName: products[j][0] }));
        }
      }
    });
    console.info('Demo fixtures ready: 12 pharmacies, 20 products, 100 listings, 5 accounts, coverage, favorites and historical orders.');
    console.info('Accounts: demo_admin, demo_farmaceutico, demo_farmaceutico2, demo_cliente, demo_cliente2. Use the password supplied at first creation.');
  } finally {
    await AppDataSource.destroy();
  }
}
main().catch(error => { console.error('Demo seed failed:', error); process.exitCode = 1; });
