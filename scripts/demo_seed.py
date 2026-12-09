# Builds supabase/demo_seed.sql: fake clients, door pins, quotes, jobs, invoices and expenses
# for a demo company (for Instagram videos). Run the SQL in Supabase after setting the company name.
import random, json, datetime as dt
random.seed(7)
CENTER = (43.9720, -79.2470)  # residential streets, Stouffville ON
FIRST = ["Mike","Sarah","Dave","Jen","Chris","Amanda","Steve","Laura","Kevin","Megan","Ryan","Nicole","Jason","Ashley","Mark","Emily","Paul","Rachel","Tom","Kim","Brian","Lisa","Greg","Heather"]
LAST = ["Thompson","Patel","Wilson","Nguyen","MacDonald","Singh","Campbell","Brown","Chen","Murphy","Roberts","Fraser","Gill","Stewart","Lee","Kowalski","Martin","Reid"]
STREETS = ["Maple Crescent","Ridgewood Drive","Ashford Court","Millbrook Lane","Sunset Trail","Hawthorn Avenue","Cedarvale Road","Pinehurst Way","Willow Gate","Brookside Drive"]
SERV = [("window_cleaning","Window cleaning",(180,420)),("gutter_cleaning","Gutter cleaning",(140,260)),("pressure_washing","Pressure washing",(220,520)),("holiday_lighting","Holiday lighting",(450,1400))]
ADDONS = {"window_cleaning":[("Screen wash",40),("Track detailing",35)],"gutter_cleaning":[("Downspout flush",45),("Gutter guards",220)],
          "pressure_washing":[("Driveway sealing",180),("Patio stones",120)],"holiday_lighting":[("Tree wrap",150),("Takedown & storage",250)]}
TODAY = dt.date.today()
def q(s): return "'" + str(s).replace("'", "''") + "'"
def phone(): return f"905-{random.randint(200,999)}-{random.randint(1000,9999)}"
out = []
A = out.append
A("-- Demo data for Instagram videos. Change the company name on the next line, then run in Supabase.")
A("do $$\ndeclare cid uuid; uid uuid; c uuid[] := '{}'; p uuid; j uuid; qt uuid; k int;\nbegin")
A("  select id, owner_id into cid, uid from companies where name = 'DEMO_COMPANY_NAME' order by created_at desc limit 1;")
A("  if cid is null then raise exception 'Demo company not found'; end if;")
A("  delete from invoices where company_id = cid; delete from jobs where company_id = cid; delete from quotes where company_id = cid;")
A("  delete from pins where company_id = cid; delete from expenses where company_id = cid; delete from customers where company_id = cid;")
A("  update companies set services = array['window_cleaning','gutter_cleaning','pressure_washing','holiday_lighting'], dev_mode = false, plan = 'business' where id = cid;")

people = []
used = set()
for i in range(18):
    while True:
        n = f"{random.choice(FIRST)} {random.choice(LAST)}"
        if n not in used: used.add(n); break
    addr = f"{random.randint(2,98)*2} {random.choice(STREETS)}, Stouffville, ON"
    svc = random.choice(SERV)
    tags = random.choice([[],["VIP"],["Repeat"],["Referral"],["VIP","Repeat"]])
    src = random.choice(["door_to_door","door_to_door","door_to_door","referral","google","instagram"])
    people.append(dict(name=n, addr=addr, phone=phone(), email=n.lower().replace(" ",".")+"@example.com", svc=svc, tags=tags, src=src))
    A(f"  insert into customers(company_id, created_by, name, phone, email, address, tags, lead_source, created_at) values (cid, uid, {q(n)}, {q(people[-1]['phone'])}, {q(people[-1]['email'])}, {q(addr)}, array{json.dumps(tags).replace(chr(34), chr(39))}::text[], {q(src)}, now() - interval '{random.randint(3,60)} days') returning id into p; c := c || p;")

# Pins: a few streets' worth of doors
statuses = ["not_home"]*14 + ["come_back"]*8 + ["not_interested"]*7 + ["sold"]*6 + ["dnk"]*2
random.shuffle(statuses)
for i, st in enumerate(statuses):
    lat = CENTER[0] + (i // 8) * 0.0009 + random.uniform(-0.00012, 0.00012)
    lng = CENTER[1] + (i % 8) * 0.00055 + random.uniform(-0.00008, 0.00008)
    addr = f"{(i%8)*4+10} {STREETS[i//8 % len(STREETS)]}, Stouffville, ON"
    svc = random.choice(SERV)
    notes = {"come_back":"Said come back on the weekend","not_home":"","not_interested":"Does it himself","sold":"Wants it before Christmas","dnk":"No soliciting sign"}[st]
    A(f"  insert into pins(company_id, created_by, lat, lng, address, status, service, notes, created_at) values (cid, uid, {lat:.6f}, {lng:.6f}, {q(addr)}, {q(st)}, {q(svc[0] if st in ('sold','come_back') else '')}, {q(notes)}, now() - interval '{random.randint(0,10)} days');")
# client pins for customers
for i, pe in enumerate(people[:10]):
    lat = CENTER[0] + random.uniform(-0.004, 0.006); lng = CENTER[1] + random.uniform(-0.006, 0.006)
    A(f"  insert into pins(company_id, created_by, lat, lng, address, status, name, phone, service, customer_id) values (cid, uid, {lat:.6f}, {lng:.6f}, {q(pe['addr'])}, 'client', {q(pe['name'])}, {q(pe['phone'])}, {q(pe['svc'][0])}, c[{i+1}]);")

def items_for(svc):
    key, label, (lo, hi) = svc
    base = round(random.randint(lo, hi) / 5) * 5
    its = [{"id": f"i{random.randint(1000,9999)}", "service": key, "description": label, "qty": 1, "price": base}]
    if random.random() < .6:
        name, price = random.choice(ADDONS[key])
        its.append({"id": f"i{random.randint(1000,9999)}", "service": key, "description": name, "qty": 1, "price": price})
    sub = sum(i["qty"] * i["price"] for i in its)
    return its, sub

# Quotes
qstates = ["accepted"]*6 + ["sent"]*4 + ["draft"]*2 + ["declined"]*2
for i, st in enumerate(qstates):
    pe = people[i]; its, sub = items_for(pe["svc"]); tax = round(sub * .13, 2); total = round(sub + tax, 2)
    days = random.randint(1, 25)
    extra = ""
    if st == "accepted": extra = f", signed_name, approved_at, viewed_at) values ({{base}}, {q(pe['name'])}, now() - interval '{days-1} days', now() - interval '{days} days')"
    elif st == "declined": extra = f", declined_at, viewed_at) values ({{base}}, now() - interval '{days-1} days', now() - interval '{days} days')"
    elif st == "sent": extra = f", viewed_at) values ({{base}}, {'now()' if random.random()<.5 else 'null'})"
    else: extra = ") values ({base})"
    base = (f"cid, uid, c[{i+1}], {q(pe['name'])}, {q(pe['phone'])}, {q(pe['email'])}, {q(pe['addr'])}, {q(pe['svc'][1])}, {q(st)}, "
            f"{q(json.dumps(its))}::jsonb, {sub}, 0.13, {tax}, {total}, {'null' if st=='draft' else f'now() - interval {q(str(days)+chr(32)+chr(100)+chr(97)+chr(121)+chr(115))}'}, now() - interval '{days+1} days'")
    A(f"  insert into quotes(company_id, created_by, customer_id, client_name, phone, email, address, title, status, items, subtotal, tax_rate, tax, total, sent_at, created_at"
      + extra.replace("{base}", base) + (" returning id into qt;" if True else ";"))

# Jobs: done in the past, today, upcoming
times = ["08:30","09:00","10:30","12:00","13:30","15:00"]
jobs = []
for i in range(22):
    pe = people[i % len(people)]
    if i < 9: day = TODAY - dt.timedelta(days=random.randint(1, 21)); st = "done"
    elif i < 12: day = TODAY; st = ["in_progress","scheduled","scheduled"][i-9]
    else: day = TODAY + dt.timedelta(days=random.randint(1, 14)); st = "scheduled"
    _, sub = items_for(pe["svc"])
    t = times[i % len(times)]
    jobs.append((i, pe, st, sub))
    A(f"  insert into jobs(company_id, created_by, customer_id, customer_name, address, scheduled_on, start_time, status, service, price, crew_ids) values (cid, uid, c[{(i % len(people))+1}], {q(pe['name'])}, {q(pe['addr'])}, '{day.isoformat()}', '{t}', '{st}', {q(pe['svc'][1])}, {sub}, array[uid]) returning id into j;")
    if st == "done" and i < 8:
        tax = round(sub * .13, 2); total = round(sub + tax, 2)
        inv_st = ["paid","paid","paid","paid","sent","sent","overdue","paid"][i]
        paid = total if inv_st == "paid" else 0
        its = json.dumps([{"id": f"v{i}", "description": pe["svc"][1], "qty": 1, "price": sub}])
        A(f"  insert into invoices(company_id, created_by, customer_id, job_id, client_name, phone, email, address, items, subtotal, tax_rate, tax, total, amount_paid, status, issued_at, sent_at, due_date, paid_at) values (cid, uid, c[{(i % len(people))+1}], j, {q(pe['name'])}, {q(pe['phone'])}, {q(pe['email'])}, {q(pe['addr'])}, {q(its)}::jsonb, {sub}, 0.13, {tax}, {total}, {paid}, '{inv_st}', '{day.isoformat()}', '{day.isoformat()}', '{(day + dt.timedelta(days=14)).isoformat() if inv_st != 'overdue' else (TODAY - dt.timedelta(days=3)).isoformat()}', {('now() - interval ' + q(str(random.randint(0,6)) + ' days')) if inv_st=='paid' else 'null'});")

# Expenses
for desc, cat, amt, vendor in [("Fuel for the truck","fuel",86.40,"Petro-Canada"),("Squeegee rubbers + scrubber sleeves","materials",64.97,"Window Cleaning Warehouse"),
    ("Ladder stabilizer","equipment",129.00,"Home Depot"),("Fuel","fuel",74.10,"Esso"),("Gutter scoops & bags","materials",38.50,"Canadian Tire"),
    ("Liability insurance (monthly)","insurance",112.00,"Zensurance"),("C9 bulbs, 4 boxes","materials",219.80,"Christmas Lights Etc"),("Fuel","fuel",91.25,"Petro-Canada")]:
    A(f"  insert into expenses(company_id, created_by, amount, category, description, vendor, spent_on) values (cid, uid, {amt}, '{cat}', {q(desc)}, {q(vendor)}, current_date - {random.randint(0,20)});")
A("end $$;")
open("/home/claude/crm/supabase/demo_seed.sql", "w").write("\n".join(out) + "\n")
print(len(out), "lines")
