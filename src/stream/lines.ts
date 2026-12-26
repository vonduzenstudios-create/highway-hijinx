/**
 * Everything his chat can say. `{item}` is what he threw, `{car}` what it hit, `{n}` how many are wrecked, `{want}` what is asked for.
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
  replay: ['REPLAY', 'run it back', 'zoom in zoom in', 'the FACE', 'pause it on his face', 'better from this angle', 'im saving this one', 'the edit is crazy for a guy with a bike', 'again', 'frame it'],
  getaway: ['is he LAUGHING', 'the laugh is terrifying', 'he doesnt care at all', 'hes skipping. he is SKIPPING', 'cartwheels are crazy', 'sir this is a crime scene', 'mom|Careful on that hill!', 'RUN', 'cop|please stay where you are, big fan'],
  drive: ['did he just STEAL A CAR', 'grand theft content', 'hes driving now', 'eyes on the road not on chat', 'dont read chat while driving', 'mom|Both hands on the wheel!', 'law|adding that to the list', 'does he have a license', 'nice car whose is it'],
  chase: ['COPS', 'WEEWOO', 'POLICE POLICE POLICE', 'here they come', 'cop|look behind you', 'mom|Pull over and be polite', 'law|now would be a good time to have a lawyer', 'floor it', 'told 3 friends to tune in', 'throw something at them'],
  escaped: ['HE GOT AWAY', 'no way', 'how is this man free', 'cop|every time', 'uncatchable', 'GOAT of bad decisions'],
  caught: ['BUSTED', 'its over', 'free him', 'dont free him', 'cop|got him. i mean oh no', 'law|my rates start at 400 an hour', 'mom|I will bring you a sandwich', 'worth it', 'stream from jail when'],
  fart: ['DID THE COP JUST', 'nah', 'on his HEAD', 'im crying', 'justice has a smell', 'best stream ever', 'clip it clip it clip it'],
  bye: ['same time tomorrow?', 'good stream', 'best 5 minutes of my week', 'i need to rethink my life', 'mod|thanks all, im going to lie down'],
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
  idle: ['Say hello to my dog Kevin.', 'Is this live? Am I on television?', 'Blink twice if you have a plan.', 'I meant to pay my electricity bill with this.'],
  mom: ['Please buy a warm hat. Love, Mom.', 'This is for vegetables. Love, Mom.'],
} satisfies Record<string, readonly string[]>;
export type Cause = keyof typeof GIFTS;

/** How somebody asks for a thing to be thrown, for a truck to be hit, for a pile-up. */
export const ASKS = {
  item: ['throw the {want}', 'I will pay to see the {want} go', '{want}. on somebody. now', 'the {want}!! do the {want}'],
  big: ['hit something BIG. truck, bus, whatever', 'I want to see a truck get it'],
  pile: ['I want a bigger mess', 'keep them coming', 'that road still works. fix that', 'more. MORE'],
} satisfies Record<string, readonly string[]>;

/** A fan sends him something: what they write in chat, and on the card in the box. */
export const PARCEL = {
  chat: ['im mailing you a {item}. you know what to do', 'just ordered a {item} to his house', '{item} is on its way to you king', 'my {item} deserves this. shipping it tonight'],
  note: ['Do it for me. Aim well.', 'My {item} always wanted to fly.', 'My spouse hates this {item}. Make it count.', 'No refunds, no returns, no witnesses.', 'I expect to see this on stream.'],
};
