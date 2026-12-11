// Built-in word pool, split by how hard the word is to draw and to guess.
//   easy   – everyday objects you can sketch in a few strokes
//   medium – needs some detail or a second idea to get across
//   hard   – actions, concepts, rare animals and multi-part scenes

const list = (s) =>
  s
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean);

export const EASY_WORDS = list(`
apple,banana,cherry,grapes,lemon,orange,pear,strawberry,watermelon,carrot,
corn,mushroom,potato,tomato,pumpkin,pizza,burger,hot dog,sandwich,donut,
cookie,cake,ice cream,cheese,bread,egg,candy,lollipop,milk,cup,
spoon,fork,dog,cat,mouse,rabbit,horse,cow,pig,sheep,
chicken,duck,bird,owl,bee,spider,ant,ladybug,butterfly,snail,
worm,frog,turtle,snake,fish,whale,shark,crab,lion,elephant,
giraffe,monkey,bear,house,tent,castle,car,bus,truck,train,
bicycle,airplane,rocket,boat,ship,kite,balloon,sun,moon,star,
cloud,rain,snow,rainbow,mountain,island,tree,flower,leaf,grass,
cactus,hat,crown,glasses,shirt,dress,pants,sock,shoe,umbrella,
ring,toothbrush,comb,bed,chair,table,lamp,clock,door,window,
key,bell,candle,ladder,phone,computer,television,book,pencil,scissors,
hammer,guitar,drum,ball,box,heart,smile,eye,nose,ear,
mouth,hand,foot,tooth,bone,ghost,robot,snowman,gift,flag,
sword,coin
`);

export const MEDIUM_WORDS = list(`
pineapple,broccoli,onion,pepper,avocado,taco,sushi,noodles,pancake,waffle,
cupcake,popcorn,bacon,chocolate,pretzel,coffee,tea,juice,soup,salad,
french fries,goat,eagle,penguin,parrot,flamingo,peacock,swan,bat,lizard,
crocodile,dinosaur,dragon,unicorn,zebra,tiger,gorilla,kangaroo,koala,panda,
fox,wolf,deer,camel,hippo,rhino,squirrel,hedgehog,raccoon,octopus,
jellyfish,dolphin,lobster,starfish,seahorse,mermaid,alien,vampire,zombie,wizard,
pirate,ninja,knight,princess,king,queen,clown,astronaut,cowboy,doctor,
chef,firefighter,police,farmer,teacher,superhero,angel,tower,bridge,lighthouse,
igloo,barn,church,pyramid,skyscraper,windmill,school,hospital,airport,stadium,farm,
zoo,road,motorcycle,scooter,skateboard,helicopter,submarine,sailboat,canoe,tractor,
ambulance,fire truck,taxi,traffic light,tunnel,map,compass,anchor,parachute,hot air balloon,
lightning,tornado,volcano,beach,desert,forest,river,waterfall,cave,ocean,
planet,rose,sunflower,palm tree,seed,sunglasses,shorts,boot,glove,scarf,
tie,belt,backpack,watch,necklace,mirror,towel,soap,bathtub,toilet,
shower,pillow,sofa,stairs,fence,mailbox,lock,fireplace,bucket,broom,
trash can,laptop,keyboard,headphones,camera,radio,microphone,battery,light bulb,magnet,
pen,crayon,paintbrush,ruler,eraser,envelope,stamp,saw,screwdriver,shovel,
axe,rope,chain,nail,piano,violin,trumpet,soccer,basketball,baseball,
tennis,golf,bowling,football,trophy,medal,whistle,dice,puzzle,doll,
teddy bear,present,birthday,party,sandcastle,campfire,fireworks,skeleton,beard,mustache,
footprint,sleeping,running,jumping,dancing,singing,crying,laughing,fishing,cooking,
reading,painting,flying,swimming,treasure,treasure chest,money,wallet,shield,bow and arrow,
magic wand,spaceship,comet
`);

export const HARD_WORDS = list(`
fingerprint,shadow,tattoo,muscle,brain,hair,sneezing,yawning,thinking,waving,
hugging,clapping,juggling,climbing,hiccup,goosebumps,sunburn,sleepwalking,daydream,nightmare,
time machine,black hole,galaxy,meteor,eclipse,constellation,aurora,earthquake,avalanche,tsunami,
blizzard,mirage,quicksand,echo,reflection,gravity,recycling,pollution,hibernation,migration,
crystal ball,potion,satellite,drone,joystick,telescope,microscope,periscope,stethoscope,thermometer,
calculator,printer,robot arm,vacuum,wrench,toolbox,hourglass,pendulum,chandelier,escalator,
vending machine,barcode,password,wi-fi,traffic jam,jet lag,harp,flute,saxophone,xylophone,
accordion,wind chime,kite surfing,surfing,skiing,boxing,hockey,volleyball,chess,yo-yo,
tightrope,bungee jumping,skydiving,ice skating,karate,archery,trampoline,seesaw,hammock,wheelbarrow,
roller coaster,ferris wheel,carousel,catapult,drawbridge,treehouse,greenhouse,haunted house,library,museum,
mushroom house,map pin,scarecrow,cobweb,cocoon,fossil,camouflage,chameleon,platypus,armadillo,
porcupine,anteater,pelican,woodpecker,hummingbird,stingray,narwhal,piranha,artist,scientist,
lumberjack,beekeeper,magician,ventriloquist,referee,pharaoh,mummy,gladiator,samurai,viking,
cyclops,centaur,werewolf,phoenix
`);

export const WORDS_BY_LEVEL = Object.freeze({ easy: EASY_WORDS, medium: MEDIUM_WORDS, hard: HARD_WORDS });

export const DEFAULT_WORDS = [...EASY_WORDS, ...MEDIUM_WORDS, ...HARD_WORDS];

export const LEVELS = ['easy', 'medium', 'hard'];

/**
 * Word level for a round when difficulty ramps up: round 1 is always easy and
 * (with 2+ rounds) the last round is always hard, with the rest spread evenly.
 *   3 rounds → easy, medium, hard
 *   5 rounds → easy, medium, medium, hard, hard
 */
export function levelForRound(round, rounds) {
  if (rounds <= 1) return 'easy';
  const r = Math.min(Math.max(round, 1), rounds);
  return LEVELS[Math.round(((r - 1) * 2) / (rounds - 1))];
}
