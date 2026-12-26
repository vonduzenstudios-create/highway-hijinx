/**
 * Everything his chat can say. `{item}` is what he threw, `{car}` what it hit, `{n}` how many are wrecked or follow him, `{want}`
 * what is asked for, voted for or lies in his cart.
 * 'mom|…' is said by that regular (fans.ts), all else by anybody. The joke is on him and on the people who watch this.
 * No real people, brands, platforms or their emotes, and nothing about where anybody comes from or what they believe.
 */
export const CHAT = {
  hello: ['first', 'we live', 'hes back on the bridge', 'oh no hes back on the bridge', 'who let him have a bike', 'mom|Hi sweetie! Is this the cooking channel?', 'mod|reminder: no crimes in chat. chat only', 'cop|great stream. which bridge is this exactly', 'jam|morning everyone, just driving to work', 'got my snacks', 'told my boss im in a meeting', 'law|nothing i say here is legal advice', 'audio is good', 'notification squad'],
  idle: ['do something', 'is this a traffic cam', 'throw it', 'throw it throw it throw it', 'my grandma throws faster', 'im at work watching a man look at a road', 'nice view tbh', 'chat is he ok', 'content??', 'mom|Are you eating enough?', 'mom|Wear a jacket, it looks windy up there', 'cop|asking for a friend, what is your full name', 'cop|just curious, how long will you be there', 'jam|traffic moving nicely today', 'law|have you considered not doing this', 'mod|please keep chat respectful. he wont be', 'mod|i do this for free', 'carl|average following distance here is a disgrace', 'i have a exam tomorrow', 'why do i pay for internet', 'he has {n} followers and no plan', 'can you say hi to my dog', 'who else is watching in the bathroom'],
  boring: ['yawn', 'im leaving', 'nothing is happening', 'unfollowing in 10', 'the ads were better', '5 more minutes then i go outside', 'bring back the guy who reviewed ladders'],
  throw: ['HE THREW IT', 'there goes the {item}', 'not the {item}', 'rip {item}', '{item} incoming', 'bye {item}', 'he paid money for that {item}', 'oh hes actually doing it', 'mom|Is that MY {item}?', 'law|i did not see that {item}', 'carl|{item}, good mass, questionable aim', 'aim is a concept', 'heads up lol'],
  miss: ['missed', 'he missed LMAO', 'the road had it coming', 'five star landing on nothing', 'my cat has better aim', 'refund', 'that {item} died for nothing', 'air ball', 'mom|Good try honey!', 'carl|you have to lead the target', 'nobody saw that. we all saw that', 'skill issue'],
  hit: ['OHHHH', 'DIRECT HIT', 'right on the {car}', 'that {car} did nothing wrong', '{item} vs {car}, {item} wins', 'LETS GOOO', 'clip it', 'CLIP THAT', 'im screaming', 'insurance wont believe this', 'try explaining a {item} to your insurance', 'carl|beautiful load path through that {car}', 'jam|hey thats the {car} behind me', 'somebody just wanted groceries', 'WHAT A SHOT', 'law|allegedly', 'mom|Oh dear. Did you say sorry?'],
  crash: ['another one', 'BRO', 'oh thats expensive', 'theyre still coming', 'why does nobody brake', 'BRAKE. THE PEDAL. USE IT', 'jam|ok traffic is slowing down', 'jam|guys why is nobody moving', 'carl|textbook crumple', 'carl|see that? thats what the crumple zone is for', '💀💀💀', 'domino effect', 'and another one', 'that bumper is free now'],
  pileup: ['{n} CARS', '{n} cars. one man. zero shame', 'this is art', 'hes going too far and im not leaving', 'someone stop him (dont)', 'the news is gonna be so mad', 'jam|I AM IN THIS PILEUP', 'jam|chat can he see me im the one waving', 'cop|ok that is enough evidence. i mean entertainment', 'law|delete this. delete everything', 'mod|i am begging you', 'mom|I am telling your father', 'highway is now a parking lot', 'i should not be laughing', 'followed'],
  semi: ['HE HIT A TRUCK', 'thats a whole {car}', 'go big or go home, he will not go home', 'the {car} felt that', 'someones delivery is late now', 'carl|do you know how much a {car} weighs. i do'],
  patrol: ['HE HIT A COP CAR', 'thats a crime ON a crime', 'cop|hey', 'cop|that was my friend greg', 'law|im logging off now', 'cop car down', 'taxpayers in shambles'],
  eject: ['HE FLEW', 'somebody just left their car without the car', 'free flying lesson', 'did that guy just', 'SEATBELTS PEOPLE', 'hes ok hes ok he moved', '10 from me, 9.5 from the judges', 'carl|this is why i talk about seatbelts', 'mom|I hope that nice man is alright'],
  burn: ['STOP DROP AND ROLL', 'he learned that in school', 'someone get this person a hose', 'toasty', 'textbook roll honestly', 'fire marshal is typing'],
  fire: ['FIRE', 'its on fire now. of course it is', 'who brought marshmallows', '🔥🔥🔥', 'warranty void', 'carl|and thats the fuel line', 'thats not supposed to be on fire', 'warm stream'],
  blast: ['BOOM', 'WHAT WAS THAT', 'my speakers', 'my neighbours heard that', 'i felt that in my chair', 'michael from accounting just looked at my screen', 'KABOOM', 'mod|fire is against the rules i think'],
  wheel: ['the wheel left', 'run little wheel run', 'you dropped this', 'three wheels is enough', 'wheel has its own plans', 'freedom for that wheel', 'carl|that is not a wear item'],
  tyre: ['pop goes the tire', 'psssss', 'flat gang', 'tire shop owner is watching this smiling', 'rims on asphalt, my favorite song', 'four new tires please'],
  bees: ['BEES', 'NOT THE BEES', 'he threw BEES', 'the bees are innocent', 'who sells bees online', 'those bees had jobs', 'mom|You are allergic!!'],
  glasses: ['his glasses came off lmaooo', 'airbag 1 glasses 0', 'he cant see the damage, lucky him', 'someone find those glasses', 'specs: deleted', 'that airbag chose violence'],
  stuck: ['the {item} is IN THE WINDSHIELD', 'its just stuck there', 'nice hood ornament. too high', 'wipers wont fix that', 'free {item} with every {car}', 'he is driving behind a {item} now', 'carl|laminated glass. it did its best', 'mom|Can he see around that?'],
  inside: ['the {item} is INSIDE THE CAR', 'it went IN', 'new passenger', 'is the {item} wearing a seatbelt', 'carpool lane, legally', 'straight through the glass, no knocking', 'cop|the {item} now counts as an occupant', 'carl|and that is why nobody keeps things on the dashboard'],
  lap: ['IT IS IN HIS LAP', 'the {item} just SAT on somebody', 'hold this for me', 'congratulations its a {item}', 'worst delivery driver ever', 'nobody ordered that', 'they are holding it. why are they HOLDING it', 'mom|Say sorry to them, honey'],
  clings: ['they cant see ANYTHING', 'peekaboo', 'driving by memory now', 'the {item} said no windshield today', 'wipers. WIPERS', 'the {car} is wearing it', 'law|visibility: none. case: strong'],
  through: ['IN ONE SIDE AND OUT THE OTHER', 'it did not even stay', 'the {car} has a tunnel now', 'fresh air package installed', 'did that go THROUGH', 'carl|barely lost any speed'],
  golf: ['FORE', 'its raining golf balls', 'worst driving range in the state', 'hole in one. hole in all of them', 'par 4 lanes', 'the {car} is a dimple now', 'my uncle lost those in 1998'],
  egg: ['EGGS', 'breakfast is served', 'scrambled', 'sunny side windshield', 'wipers make it worse. they always make it worse', 'thirty eggs. in THIS economy', 'mom|People could have eaten those'],
  can: ['drinks are on him', 'fizz everywhere', 'exact change only', 'the vending machine finally gave something back', 'shaken, then thrown', 'i put a dollar in that one'],
  dozens: ['{n} hits and counting', 'thats {n}', 'someone is counting right. {n}?', 'that sound is so good', 'who sweeps that up', 'every car gets one'],
  swing: ['HERE IT COMES AGAIN', 'back for seconds', 'the ball remembers', 'who gave him construction equipment', 'demolition season', 'it swings BOTH ways', 'the {car} was not on the schedule', 'carl|a pendulum has no opinion'],
  dragged: ['he is TAKING IT WITH HIM', 'the {item} lives there now', 'sparks!! SPARKS', 'my car makes that noise too', 'free {item} with every {car}', 'does he not HEAR that', 'carl|that is coming out of the deposit', 'mom|Pull over, dear!'],
  hooked: ['HE CAUGHT ONE', 'gone fishing', 'reel it in', 'that is a {car}, throw it back', 'thats a keeper', 'what bait does he use', 'jam|please not me please not me'],
  yanked: ['BOING', 'AND BACK IT GOES', 'the driver has questions', 'he is going backwards. HE IS GOING BACKWARDS', 'physics said come here', 'foot on the gas, still going home', 'carl|that is about two tons on a string'],
  snapped: ['it SNAPPED', 'and it is gone', 'the one that got away', 'money down the road', 'get a stronger one', 'carl|told you. two tons'],
  rockets: ['FIREWORKS', 'ooooh', 'aaaah', 'happy new year to that guy only', 'duck', 'the dog is under the bed now, thanks', 'mom|Not so close to the road!'],
  smoke: ['where did the road go', 'chat i cant see', 'neither can they', 'is my screen broken', 'free fog', 'everyone just braked at once. everyone', 'jam|i can not see my own hood'],
  gas: ['pssssssss', 'it has an ENGINE now', 'nobody light anything', 'why is it hissing', 'run', 'carl|that valve is not supposed to do that', 'mod|step away from the hissing'],
  replay: ['roll the footage', 'he filmed ALL of it', 'how many cameras does this man have', 'zoom in zoom in', 'im saving this one', 'the edit is crazy for a guy with a bike', 'he does his own camera work', 'frame it', 'next camera next camera', 'told everyone to come and see this', 'mod|he calls it a documentary', 'mom|You film so nicely, honey', 'cop|please keep all of these files', 'law|you FILMED it?'],
  camFall: ['he taped a camera to the {item}', '{item} CAM', 'pov: you are a {item}', 'rip {item}, and rip that camera', 'i can see the {car} coming', 'the {item} never blinked', 'best seat in the house, sort of', 'carl|good tape, that'],
  camSeat: ['WHEN did he put a camera in that {car}', 'how is there a camera IN THE CAR', 'pov: worst day of your life', 'i felt that', 'the hands on the wheel. poor thing', 'this angle should be illegal. it is', 'cop|sir how did you get into the {car}', 'law|do not answer how you got that one', 'jam|wait is there one in my car'],
  camVerge: ['he hid one in the GRASS', 'nature documentary', 'and here we see the {car} in the wild', 'the grass has eyes', 'that camera is braver than me', 'low angle, he went to film school', 'so thats what he was doing down there this morning'],
  camSmash: ['he has a camera THERE too', 'of course he got this one as well', 'slow it down. more', 'look at the {car} fold', 'different angle, same mistake', 'he knew exactly where to put it', 'carl|watch the front end here', 'jam|there i am in the back! hi!'],
  camWall: ['he put one at the barrier. he KNEW', 'the barrier did its job', '{car} meets wall, wall wins', 'that camera got dust on it', 'carl|and that is what a barrier is for'],
  camBag: ['there is one on the DASHBOARD', 'the FACE', 'pause it on the face', 'slow motion airbag, i can die happy', 'that is my new wallpaper', 'he broke into a {car} for this shot', 'carl|thirty milliseconds, start to finish', 'mom|Oh, that must sting'],
  camFlight: ['HE HAS A DRONE?', 'since when does he own a drone', 'the drone work is incredible', 'follow him follow him follow him', 'keep him in the frame', 'sports channel quality', 'mom|Is he all right? Show me he is all right'],
  camFire: ['the drone got ALL of it', 'fly closer. not that close', 'roll. ROLL. good', 'he rolls better in slow motion', 'the drone is sweating', 'he is fine. sooty, but fine'],
  camMoney: ['look at them GO', 'dignity: 0, dollars: 40', 'i would be down there too ngl', 'he is stuffing it in his SHIRT', 'they left the doors open and everything', 'mom|Someone will get run over for a five!', 'law|that is littering, technically'],
  camDrag: ['who taped a camera THERE', 'the {item} is doing 60', 'asmr for bad people', 'shes going to need a new bumper', 'smells like sparks in here', 'he just keeps DRIVING'],
  camShoes: ['one shoe down', 'the SOCKS', 'he is not going anywhere', 'just leave the shoes man', 'left foot is winning', 'that is his good pair'],
  getaway: ['is he LAUGHING', 'the laugh is terrifying', 'he doesnt care at all', 'hes skipping. he is SKIPPING', 'cartwheels are crazy', 'sir this is a crime scene', 'mom|Careful on that hill!', 'RUN', 'cop|please stay where you are, big fan'],
  drive: ['did he just STEAL A CAR', 'grand theft content', 'hes driving now', 'eyes on the road not on chat', 'dont read chat while driving', 'mom|Both hands on the wheel!', 'law|adding that to the list', 'does he have a license', 'nice car whose is it'],
  chase: ['COPS', 'WEEWOO', 'POLICE POLICE POLICE', 'here they come', 'cop|look behind you', 'mom|Pull over and be polite', 'law|now would be a good time to have a lawyer', 'floor it', 'told 3 friends to tune in', 'throw something at them'],
  escaped: ['HE GOT AWAY', 'no way', 'how is this man free', 'cop|every time', 'uncatchable', 'GOAT of bad decisions'],
  caught: ['BUSTED', 'its over', 'free him', 'dont free him', 'cop|got him. i mean oh no', 'law|my rates start at 400 an hour', 'mom|I will bring you a sandwich', 'worth it', 'stream from jail when'],
  fart: ['DID THE COP JUST', 'nah', 'on his HEAD', 'im crying', 'justice has a smell', 'best stream ever', 'clip it clip it clip it'],
  still: ['wait its still on', 'he never turned it off', 'are we going home with him', 'did he just bring us home', 'does this ever end', 'mod|do i get to go home too', 'day job? never heard of it'],
  desk: ['get something HEAVY', 'watching a man shop at 11 pm. again', 'what are we dropping tomorrow', 'scroll slower', 'read the reviews out loud', 'mom|Do you need all that?', 'mom|Is that desk ever going to be tidied?', 'law|keep the receipts. or dont', 'cop|could you turn the camera to an envelope with your address on it', 'carl|look at the kilos, not at the price', 'is that a wanted poster of himself', 'jam|get something soft please', 'spend our money king', 'i have shopped here since you started', '{n} followers and he still buys used pallets', 'mod|no phone numbers in chat', 'the cactus is doing better than him'],
  look: ['ooh the {want}', 'zoom in on the {want}', 'think of what the {want} could do', 'the {want} has our blessing', 'not the {want}. ok yes the {want}', 'carl|solid choice, that {want}'],
  cart: ['HE IS BUYING THE {want}', 'the {want} is in the cart', '{want} {want} {want}', 'some driver is asleep right now with no idea about the {want}', 'mom|What do you need a {want} for?', 'yes. the {want}', 'poor {want}', 'W purchase'],
  uncart: ['put the {want} BACK', 'he took out the {want}. unfollowed', 'coward. buy the {want}', 'justice for the {want}'],
  order: ['ORDERED', 'overnight delivery is a crime against sleep', 'cant wait for tomorrow', 'traffic report: bad', 'jam|calling in sick tomorrow', 'the courier has no idea what he is part of'],
  broke: ['he bought NOTHING', 'saving for a lawyer', 'bottles again tomorrow i guess', 'broke arc'],
  bed: ['is he going to bed with the camera on', 'brush your teeth', 'mom|Teeth!', 'jump jump jump', '10 for the dive', 'mod|finally', 'the bed did nothing wrong'],
  asleep: ['we are really watching a man sleep', 'he sleeps like a guilty man. no he doesnt', 'shhh', 'does he sleep in the mask', 'this is weirdly calming', 'cop|sweet dreams. what town is this', 'mom|Look at him. An angel.', 'wake him up', 'WAKE HIM UP', 'somebody pay for the alarm', 'i fell asleep too'],
  alarm: ['HAHAHA', 'HE JUMPED', 'again', 'AGAIN', 'worth every cent', 'mom|Let him sleep!!', 'who paid for that', 'his face', 'thats evil. do it again', 'clip it'],
  muted: ['boooo', 'he muted us', 'fine. good night', 'mom|Thank you.', 'he needs steady hands i guess'],
  door: ['unbox it', 'shake it', 'that one is from me', 'whats in the box', 'nice porch. suspicious porch', 'cop|lovely house. is there a number on it', 'mom|You have to cut the grass, honey', 'his mailman deserves a raise', 'who keeps sending him things. oh right, us'],
  way: ['commuting to the crime', 'he is EARLY', 'ring the bell', 'helmet??', 'mom|Helmet!', 'the most dangerous man on two wheels', 'todays the day. every day is the day', 'jam|just left home, roads look clear', 'law|you can still turn around'],
  may: ['no hands', 'NO HANDS', 'no hands no hands no hands', 'do a trick', 'let go of the bar'],
  go: ['LOOK MOM', 'mom|HANDS. ON. THE. BAR.', 'hes doing it', 'keep going keep going', 'he is flying', 'a little longer'],
  safe: ['smooth', 'paid', 'circus is hiring', 'ok that was clean'],
  fell: ['HAHAHAHA', 'he nearly ate the road', 'gravity remembers you', 'money back', 'mom|I SAID.', 'thats karma on two wheels'],
  clipped: ['CLIPPED', 'thats the one', 'posting this everywhere', 'my group chat needs this', 'saved'],
  dull: ['you clipped nothing', 'thats a clip of a road', 'timing is a skill', 'press it when something happens'],
  viral: ['ITS EVERYWHERE', 'my dentist showed me this clip', 'they played it on the news', 'here from the clip', 'i also came from the clip'],
  fresh: ['here from the clip', 'the clip did numbers', 'good clip last night'],
  dared: ['do it', 'he wont', 'he wont do it', 'take the dare', 'i dare you to take the dare', 'mom|You do not have to do this.', 'free money', 'law|please dont'],
  took: ['HE SAID YES', 'oh hes serious', 'no way he pulls this off', 'he will regret this', 'lets gooo'],
  won: ['HE DID IT', 'ok ok ok', 'pay the man', 'how', 'i take back everything', 'built different. badly, but different'],
  lost: ['LMAO', 'he failed', 'so confident. so wrong', 'unfollowed', 'i want the last ten seconds back', 'mom|You tried your best.'],
  chicken: ['chicken', 'bok bok', 'he read it and looked away', 'too scared', 'all talk'],
  voting: ['{want}', '{want}!!', 'vote {want}', '{want} or i leave', 'everyone vote {want}', 'i voted twice', 'rigged', 'hold it up so we can see', 'mod|one vote each please'],
  voted: ['the people have spoken', '{want} it is', 'democracy works', 'i did not vote for this', 'the {want} wins'],
  leak: ['cop|he just went under the bridge with the green sign', 'cop|white van on his left, he is behind it', 'cop|units, he is in the middle lane', 'cop|he said something about the next exit', 'cop|great driving! which exit are you taking'],
  back: ['WHERE DID YOU GO', 'lost the signal, sure', 'he went dark on us', 'day 1 again lol', 'cop|we were worried about you', 'never leave us again', 'my whole day was a black screen'],
  night: ['turn on a light', 'cant see anything and still scared', 'night stream lets go'],
  rain: ['bro is soaked', 'wet road, this is gonna be good', 'mom|You will catch a cold'],
  hail: ['its hailing and he is still out there', 'even the sky is throwing things'],
  snow: ['snow stream', 'summer tires in this weather, brave', 'mom|WHERE ARE YOUR GLOVES'],
  asked: ['DO IT', 'yes yes yes', 'take the money', '{want} {want} {want}', 'chat voted, its the law'],
  filled: ['HE DID IT', 'a man of his word', 'he will do anything for money', 'dignity: sold', 'this is what we pay for'],
  gone: ['he ignored it', 'too scared', 'coward', 'money back in the pocket'],
  paid: ['big spender', 'who has that kind of money', 'W', 'put it on the pile'],
  warm: ['someone is gonna call the cops', 'cop|nobody has called us. yet', 'people are filming YOU now', 'getting warm up there'],
  hot: ['bro they are coming', 'GET ON THE BIKE', 'leave now', 'dont leave now', 'one more. just one more', 'law|leave. now', 'i hear sirens'],
  choice: ['STAY', 'stay stay stay', 'one more', 'GO HOME', 'dont you dare touch that bike', 'mom|Come home, dinner is ready', 'cop|you should definitely stay', 'law|bike. now', 'ONE MORE WAVE'],
  stays: ['HE STAYED', 'hes insane', 'too far? never heard of it', 'yesss', 'this can only go wrong'],
  leaves: ['smart', 'boooo', 'coward (affectionate)', 'pedal faster', 'the slowest getaway in history', 'ring the bell'],
} satisfies Record<string, readonly string[]>;
export type Topic = keyof typeof CHAT;

/** What comes with a donation, read aloud up there on the bridge. */
export const GIFTS = {
  crash: ['That was my car. Worth it.', 'I should be saving for a house. Here you go.', 'This is my lunch money. I regret nothing.', 'For the hospital bills. Yours, eventually.', 'You are what is wrong with the world. Keep it up.', 'My therapist said to stop watching you. I fired my therapist.', 'Buy yourself a conscience. Or another brick.', 'Hello from the car behind the car behind that one.', 'I showed my kids this. They live with their mother now.', 'You have a gift. Please never use it near me.'],
  big: ['That was the greatest thing I have ever seen, and I was at my own wedding.', 'My insurance company hates you personally.', 'Take my rent. Take it.', 'I just stood up and clapped alone in my kitchen.', 'Do you ever feel bad? Do not answer that.', 'Somebody give this man a job so he stops.'],
  fire: ['For marshmallows.', 'Smokey, with a hint of lawsuit.', 'Please tell the road I said sorry.'],
  chase: ['Gas money. Drive.', 'Turn left. I do not know where you are, but turn left.', 'Bail fund. Donation one of many.', 'If you get caught you never knew us.'],
  caught: ['Bail fund.', 'Tell the officer hello from chat.', 'I am putting this towards your lawyer. Or a hat.'],
  aboard: ['I would like my windshield back.', 'That was my passenger seat.', 'Put this toward a new windshield. Not mine. I laughed too hard.', 'I now drive with a helmet. Thank you.'],
  footage: ['For another camera. Put it somewhere worse.', 'For the tape. You must go through so much tape.', 'Your camera work is better than your character.', 'I watched that one four times. Take this.', 'For that camera. It has seen things.'],
  idle: ['Say hello to my dog Kevin.', 'Is this live? Am I on television?', 'Blink twice if you have a plan.', 'I meant to pay my electricity bill with this.'],
  alarm: ['Wake up.', 'WAKE UP.', 'Your bed is on fire. It is not. Good night.', 'It is Monday.', 'Did you lock the door?', 'You are late for work. You have no work.', 'Hello. It is chat. We are in your room.', 'Someone is at the window. It is the moon.', 'What was that noise? It was me. I paid for it.'],
  stay: ['As promised. Now stay there.', 'Do not disappoint us.', 'One more wave. Then therapy.'],
  stunt: ['For the hands. Or the lack of them.', 'My heart stopped twice. Good value.'],
  dare: ['A deal is a deal.', 'I did not think you would do it. I should have known.', 'Take it. I have to go and think about my life.', 'I told my wife you would fail. I owe her dinner and you money.'],
  mom: ['Please buy a warm hat. Love, Mom.', 'This is for vegetables. Love, Mom.'],
} satisfies Record<string, readonly string[]>;
export type Cause = keyof typeof GIFTS;

/** How somebody asks for a thing to be thrown, for a truck to be hit, for a pile-up. */
export const ASKS = {
  item: ['throw the {want}', 'I will pay to see the {want} go', '{want}. on somebody. now', 'the {want}!! do the {want}'],
  big: ['hit something BIG. truck, bus, whatever', 'I want to see a truck get it'],
  pile: ['I want a bigger mess', 'keep them coming', 'that road still works. fix that', 'more. MORE'],
} satisfies Record<string, readonly string[]>;

/** Somebody offers part of the price of a thing in the store. */
export const CHIPS = ['I want to see this one fly', 'buy it and I help', 'my treat. half of it', 'do it for chat', 'I sold my bike for this'];

/** What a clip is called. */
export const CLIPS = {
  flight: ['Man leaves car', 'He forgot something: the car', 'One seat too many', 'Unplanned exit'],
  fire: ['{car}, well done', 'He told it to cool down', 'Hot day for a {car}'],
  strike: ['{item} vs {car}', '{car}, meet {item}', 'Free {item}, no returns', 'It came with a {item}'],
  smash: ['Two cars become one', '{car} learns to park', 'Following distance: zero', 'A {car} makes new friends'],
  none: ['Road, with cars', 'Nothing happens for two seconds', 'Test video, please ignore'],
} satisfies Record<string, readonly string[]>;

/** A fan sends him something: what they write in chat, and on the card in the box. */
export const PARCEL = {
  chat: ['im mailing you a {item}. you know what to do', 'just ordered a {item} to his house', '{item} is on its way to you king', 'my {item} deserves this. shipping it tonight'],
  note: ['Do it for me. Aim well.', 'My {item} always wanted to fly.', 'My spouse hates this {item}. Make it count.', 'No refunds, no returns, no witnesses.', 'I expect to see this on stream.'],
};
