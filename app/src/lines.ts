// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// What Home says to the artist, one line at a time. Our own words. Each group
// has greetings that go with its lines, and `when` says when it is its turn:
// "" always, "h22-4" between these hours, "d5" on a day of the week (0 is
// Sunday), "back" on coming back, or days of the year. "ng" is for Nigeria.

export interface Group { when: string; hellos: string[]; lines: string[] }
const group = (when: string, hellos: string, lines: string): Group => ({ when, hellos: hellos.split('|'), lines: lines.trim().split('\n') });

export const GROUPS: Group[] = [
group('', 'Hey, chef|Welcome, chef|Order up', `
What are we cooking today?
Low heat makes the deepest flavour. Take your time.
Salt it with a little truth.
A good hook feeds people for years.
The kitchen is hot. So are you.
Somebody out there is hungry for this one.
Taste it before you serve it. Then serve it loud.
Your audience awaits the chef.
Leave the recipe. Trust your tongue.
Leftovers from yesterday can still be the main course.
Today's special: whatever you have been hiding.
Start with the stock. The spice comes later.
One pot, one beat, one voice. That is a meal.
Let it simmer. Great songs hate to be rushed.
Nobody remembers the plate. They remember the taste.
You bring the heat, we hold the pan.
Raw is fine. Raw is honest.
Every classic was once a strange mix.
The secret ingredient has always been you.
Do not water it down for anyone.
Burnt a verse? Scrape it off and start again.
Slow cooked songs fall off the bone.
Set the table. The world is coming to eat.
Even crumbs of melody are worth keeping.
Season with silence. It brings out the rest.
You do not need more ingredients. You need more fire.
Cook it the way home sounds.
First the aroma, then the feast. Hum it out.
Same pot, new soup.
Let them smell it before they get a bite.
Some flavours only you can make.
Knead the line until it rises.
The best dishes come from small kitchens.
Serve the feeling while it is warm.
A pinch of pain, a spoon of hope.
Nothing here is overcooked. Try one more.
Feed the song first. The numbers eat later.
You are the menu tonight.
Sweet melody, bitter words. That balance is yours.
The pot is on. What goes in first?
Make something people ask seconds of.
Plain rice, perfect pepper. Keep it simple.
Your ear is the best spoon you own.
Do not serve what you would not eat.
A song is a meal for people you never met.
Stir the memory. See what floats up.
Chop the verse. Keep the flavour.
Fire tests the pot, then it feeds the house.
The apron looks good on you. Get to work.
There is room at the table for your sound.
Hunger wrote more hits than comfort did.
Add your grandmother's proverb. Watch it work.
Not every pot must boil at once.
Serve it with your own hands.
Dinner is a chorus. Everybody joins in.`),
group('', 'Hey, storyteller|Dear writer|Pen ready', `
The pen remembers what the mouth forgets.
Write the line you are afraid to say.
Your worst day still owes you a good verse.
A blank page is only silence waiting for you.
Say less. Mean all of it.
The first line opens the door. Kick it.
Write it ugly. Make it beautiful tomorrow.
Every scar has a second verse.
Ink dries. Truth does not.
You have lived too much to write too little.
Put the feeling down before it cools.
Rhyme is the ribbon. The story is the gift.
One honest line outweighs ten clever ones.
Write to one person. Millions will feel it.
Cross it out. That is writing too.
The pen is light. What it carries is not.
Your notes app has a hit in it somewhere.
Start in the middle. That is where it hurts.
If it scares you a little, it is the right line.
Words are free. Say something expensive.
Somebody will tattoo a line you write one day.
Ask the question. Let the chorus answer.
Do not explain the tear. Describe the pillow.
The truth rhymes more often than you think.
Say it simply. Simple travels far.
You are one sentence away.
Write the letter you never sent.
Tell it like the walls are listening.
Good writers borrow from life and never return it.
Let the verse whisper so the hook can shout.
Your story is not too small for a song.
Every name you remember is a verse.
Take the long sentence. Leave only its spine.
The pen has no filter. That is its power.
Write like nobody will ask you what it means.
What you leave out makes them lean in.
A line can hold a whole childhood.
Bleed a little. Bandage it with melody.
The page does not judge. Tell it everything.
Start with the smell of the room.
Write what your younger self needed to hear.
Paper is patient. So is this page.
The last word should leave a light on.
You do not find the words. They find you writing.
Punch lines land harder when they are true.
Mean it first. Rhyme it after.
Your language is an instrument. Play all of it.
Mix the tongues you were raised in.
Draft one is just you clearing your throat.
Some lines arrive late. Leave the door open.
Write the weather inside you.
Every full stop is a chance to breathe.
Double meanings, single heart.
Let one word do the work of five.
You can lie to people. Never to the page.
The verse knows what the caption hides.
Write it once for you and once for them.
Memory is the cheapest studio. Go in.
Turn the argument into an ad-lib.
There is poetry in how you say good night.
Dig where it is soft. Something is buried there.
Give the pain a rhythm and it starts to dance.
Your handwriting has its own accent.
The quiet ones write the loudest songs.
Read it aloud. The false word will trip you.
A metaphor is a mask that tells the truth.
Leave them one line to argue about.
The best verse is the one you almost deleted.
Write past midnight, edit after breakfast.
If the words are stuck, hum. They will follow.
You are the author. Change the ending.
Even your silence has syllables.
Keep the line that made you stop.
The wound is the well. Draw from it gently.
Speak for the one who cannot sing it.
Paint with verbs. Let the colours follow.
Your story has no understudy.
What would you say if they could hear you?`),
group('', 'Mic check|Hey, golden voice|One, two, one, two', `
Your voice is the only one of its kind. Use it.
The mic hears what you mean, not only what you say.
Clear your throat. Clear the room.
Nobody can cover the way you feel.
Breathe low. Sing high. Stand tall.
That little crack in your voice? Leave it in.
Sing it like you will not be asked twice.
The mic is on. So is history.
Your tone is your fingerprint.
Do not sound perfect. Sound present.
One take can change everything.
A whisper, close enough, is thunder.
You were born with the instrument. Tune it daily.
Let the breath stay in. It is proof you were there.
Closer to the mic. Closer to the truth.
Your voice has been somewhere. Let us hear it.
Hum first. The words are getting dressed.
They will copy the style. They cannot copy the soul.
Sing to the back row of your own heart.
Every voice is a country. Fly your flag.
You do not need permission to be loud.
Soft is not weak. Soft is close.
The booth is small. Your voice is not.
Lungs full, doubts empty.
Take two is where the nerves leave.
Sing the note you mean, then hold it to its promise.
Your accent is a melody. Keep it.
What you call imperfect, they will call yours.
Let the last word hang. They will catch it.
The voice in your head has a good pitch today.
Say it with your chest.
A true voice needs no introduction.
Warm up slowly. Then burn.
Some songs are only waiting for your throat.
Shout if you must. But mean the quiet part.
You sound like nobody else. That is the point.
Leave a little breath for the ending.
Sing it for the one who said you could not.
Your voice carries. Decide what.
Record it now. Tomorrow you will feel it differently.
The mic never lies. That is why it likes you.
There is gold in your lower notes.
A voice grows in the direction it is used.
Drink some water. Then make waves.
The best effect is feeling.
Speak softly and carry a big chorus.
Your voice is a room. Let people in.
Do not chase the note. Invite it.
Stack your voice until it sounds like a family.
Someone will hear you and feel less alone.
Hit record before the doubt wakes up.
You have a face for the stage and a voice for the ages.
Sing through the smile. Sing through the ache.
Your voice is older than your fear.
Hold the note like you hold a hand.
That thing you do with your voice? Do it more.
Every take is a photograph of today.
You cannot fake a goosebump.
Let the verse be skin and the hook be bone.
The room is quiet for a reason.
Sing it sideways. Surprise yourself.
Keep the laugh at the end of the take.
Pitch can be fixed. Passion must be brought.
Your echo is going to outlive you.
The mic is a listener who never interrupts.
Lend your voice to what matters.
Be heard before you are ready.
Open your mouth. The song is behind your teeth.
There is only one you on this track.
Low battery, high notes. Let us go.
Make the silence jealous.
Your voice can walk where words get lost.`),
group('', 'Hey, maestro|In tune today|On key as always', `
You hold the key. All we did was build the door.
Minor chord, major story.
Not every sad song is in minor.
Change the key when the room goes stale.
Stay sharp. Never fall flat.
Life went flat? You still have a scale to climb.
Black keys, white keys, one honest song.
The note between the notes is yours.
Resolve it when you are ready, not before.
Tension is only beauty that has not landed yet.
Harmony is agreement without sameness.
Two notes apart can still belong together.
Natural is also a note.
A wrong note held with courage is jazz.
Find your root. Grow from there.
Every scale starts with one small step.
You are the chord that was missing.
Some doors only open in B flat.
Accidentals happen. Keep them.
Octaves apart, still the same note. Like home.
Tune yourself before you tune the track.
The bass knows. Ask it.
Suspend the chord. Suspend their breath.
There are twelve notes. There is one of you.
Play it lower. Feel it deeper.
A great melody can be hummed by a tired person.
Your scale tips toward greatness.
Climb the melody. The view is worth it.
Let the harmony hold you up tonight.
Three notes can carry a whole village.
Dissonance is honesty before the apology.
Return to the root. It remembers you.
Keys open doors. Chords open people.
Step by step is also how scales work.
The seventh wants to go home. Do you?
Diminished is not defeated.
You are in tune with something bigger.
A fifth above yesterday. Keep rising.
Raise the bar by a semitone a day.
Even a flat can be the right note.
Perfect pitch is nice. Perfect timing is better.
Play the note that makes you close your eyes.
The melody was here before you. You just noticed.
Augment the feeling. Diminish the fear.
Every key has a relative. Call yours.
Middle C, middle ground, middle of the night.
Let the chord ring until it forgives you.
Your melody has good bones.
Play with the light off. Hear with the light on.
A chord is three friends agreeing.
Modulate, do not complicate.
The right key is the one your heart sits in.
Sing the third. That is where the mood lives.
You cannot spell harmony without listening.
If life gives you minors, make them dance.
Take it up a tone. You can reach it.
The tune picked you. Be polite and answer.
Leave the root now and then. That is a journey.
The sweetest notes stand next to the sour ones.
Every melody is a line that learned to climb.`),
group('', 'Right on time|Hey, timekeeper|Count us in', `
Your heart has kept time longer than any drummer.
You are not late. You are laid back.
Behind the beat, ahead of the game.
Time signature: yours.
Move to your own tempo. The world will adjust.
Count yourself in. Nobody else will.
Rest is also written in the music.
Miss a beat? Dance on the next one.
Every setback is a pickup beat.
The pocket is deep. Climb in.
Four counts, and everything can change.
Off beat is still on purpose.
Patience is just a slow tempo.
You set the pace. Keep it.
Let the drum say what the mouth cannot.
Time flies. Quantise it.
Good things come to those who stay in time.
One, two, and then the rest of your life.
A pause at the right moment is a drum too.
The kick is your heart, only louder.
Do not rush the drop.
Swing it. Straight lines are for rulers.
Slow is a speed. Respect it.
Break the rhythm and they will lean in.
The clap comes after the work. Listen for it.
Your timing was never wrong. It was a solo.
Keep the groove and the groove keeps you.
Tap it on the table. That is how it begins.
Steady hands, steady hats, steady heart.
The beat goes on, and so do you.
Walk in rhythm and doors open in time.
What is a second to a song that lasts for ever?
Beat the odds. Then loop it.
The downbeat is a decision.
Feet first, thinking later.
Life is a loop. Add a new layer today.
The drums have been waiting. Do not be polite.
Syncopate your problems.
Take your time. It is in four four anyway.
Some rhythms are inherited. Play yours.
Every footstep on the way here was percussion.
The metronome is only a suggestion with manners.
Make the ground remember you.
A bar at a time builds an album.
Hold the beat like a secret.
You are the drop they have been waiting for.
Shake the room, then shake their hands.
Repeat what works. Mute what does not.
Half time, full heart.
In a hurry? Make something timeless.
The bounce is in your bones.
Clock in. The rhythm section has arrived.
The silence before the kick is the best seat in the house.
Your pulse is the demo.
If it moves you, it will move them.
Beats per minute, feelings per second.
Nod your head. That is yes in every language.
Land on the one.
The groove forgives everything except fear.
Time is the only instrument everybody plays.
You kept going. That is rhythm.
Four on the floor, one in the heart.
Let it breathe between the hits.
A day without music is a missed beat.
Trust the count, then forget the count.`),
group('', 'Hey, architect|Yo, builder|Next chapter', `
Build the bridge. Someone needs to cross it.
A good hook does not catch. It holds.
The chorus is where strangers become a choir.
Verse by verse, you are building a home.
Do not fear the bridge. The other side is brighter.
Leave the intro open. Let them walk in slowly.
Your next hook is one hum away.
The hook is the handshake. Make it firm.
An outro is only a door closing gently.
First verse is who you were. Second is who you are.
Every great chorus sounds like it always existed.
Give them eight bars to fall in love.
A verse earns what a chorus spends.
Say it once and it is a line. Say it twice, a hook.
You are between verses. That is all this is.
This is not the end. It is the bridge.
Some lives have long intros. Yours is about to drop.
Pre-chorus season. Something is about to lift.
The shortest songs leave the longest marks.
Start with the ending if you know it.
Make the second verse worth staying for.
A hook is a memory you plant on purpose.
Let the chorus open like a window.
Cut the part you only like a little.
The bridge is where the song tells the truth.
Leave after the best line. Always.
Keep them waiting. Then keep the promise.
Three minutes is enough to change a mood for life.
You are the intro to something big.
Write the chorus the whole street can carry.
A loop today, a legend later.
If they sing it wrong and still sing it, you won.
Let the ending ask a question.
Hum the hook to your mother. Watch her face.
Shape the song like a story told at night.
Every section should have a reason to stay.
Big doors swing on small hinges. So do hooks.
Drop everything. Then drop the drop.
Eight bars of honesty beat sixteen of noise.
Burn no bridges. Write them.
The chorus belongs to them. The verse is yours.
Put the title where the heart is.
What repeats, remains.
Plan the song. Leave room for accidents.
A strong first line is half the album.
Make an entrance. The intro is your red carpet.
The song is finished when nothing else can leave.
Break the pattern once. That is the moment they keep.
Do not write filler. Life has enough.
One idea, held well, is a song.`),
group('', 'Hey, sound maker|Hands on the faders|Yo, engineer', `
Turn down what you do not need. That is mixing. That is life.
Gain comes before volume. In that order.
You peaked? No. You only clipped a little.
Cut the mud. Keep the roots.
Pan your worries hard left. Walk right.
Everything has a frequency. Find the good ones.
Compress the noise. Expand the dream.
Make space. The best sounds need room.
A little reverb, and yesterday sounds beautiful.
Keep some headroom. You are about to grow.
Undo exists. So be brave.
The mix is a conversation. Let everyone speak.
Mute the doubters. Solo the soul.
You do not need more tracks. You need more truth.
Leave the dust on the record. It is character.
The meter moves. So should they.
Fix it with your ears, not your eyes.
Small speakers, big songs.
If it sounds right, the rules will catch up.
Layer it like you mean to be found.
Turn it up until the neighbours have an opinion.
Your phone is a studio. Your life is the sample.
Great records were made with less than what you hold.
Filter out the fear. Boost the presence.
The noise floor is where legends start.
Automate the boring. Feel the rest.
Not every silence needs filling.
Take away one thing. Now listen.
The low end is where the honesty is.
Trust your ears. They were there first.
Master yourself. The track will follow.
Delay is not denial. It is an effect.
Your past is only a send. Turn it down a little.
Trim the start. Get to the point.
Bounce it. Then bounce to it.
Sharpen the attack. Lengthen the release.
Some feelings need a longer sustain.
Give it air. Give yourself some too.
Balance is a moving fader.
Every pro was once afraid of the red light.
Bring up the parts of you they turned down.
Do less, better, louder.
The room you are in is part of the sound.
Save often. Doubt rarely.
Wide mix, open mind.
There are no small sounds, only small speakers.
Print it. Perfection has no release date.
Distort the truth a little. Only in the guitar.
You are one export away from being heard.
Let the vocal sit where the heart sits.
Clean your samples. Keep your soul dirty.
Rough mix, smooth message.
Good taste is knowing when to stop turning knobs.
A cheap mic and a true story beats the reverse.
Your ears are tired? The song is patient.
Listen on bad earphones. That is where they live.
Louder is easy. Closer is hard.
Take the ear candy. Leave a cavity.
Every version you delete taught this one.
Pull the fader down on everything but you.
The red button is the bravest colour in the room.
Turn the rough edges toward the light.
Sound first. Settings later.
Make it work, then make it wow.
Signal over noise, always.
You cannot polish what you never recorded.`),
group('', 'Hey, superstar|Now on stage|Please welcome', `
Your audience is waiting. They just do not know your name yet.
Somewhere a crowd is learning the words you have not written.
The stage is only a floor until you step on it.
Sing for the one person in the room who needs it.
First they scroll. Then they stop. Then they stay.
Every arena started as an empty room.
Practise like the lights are on.
Your first fan is you. Do not disappoint them.
The crowd is loud. The song must be true.
Play the small rooms like they are stadiums.
Curtain up.
Somebody will play this at their wedding.
Somebody needs this song tonight.
They came for the beat. They stay for you.
Applause fades. Impact does not.
You do not need a crowd to have a voice.
Before the world sings along, you sing alone.
Leave the stage. Never leave the people.
Tonight a kid will copy your ad-lib in a mirror.
Your name fits nicely on a poster.
Be the song they send to each other at 2 a.m.
A stranger will call this song their own.
The spotlight finds those who keep working in the dark.
Ten people who feel it beat ten thousand who heard it.
Do it for the back row.
They will not remember the notes. They will remember the feeling.
Your song could be the reason someone calls home.
You are somebody's favourite artist in the making.
Fame is a guest. Craft is family.
Make them put their phones down.
Encore is a word you earn in private.
The front row is saved. Bring the song.
One day this melody will come back at you from a crowd.
Do not wait to be discovered. Be undeniable.
Let them ask who that is.
Tap the mic. The world just leaned in.
Your people will find you by your sound.
Not everyone will get it. Sing to the ones who do.
Every legend has a demo they are shy about.
The queue outside starts with one song inside.
They cannot sing along to what you never finish.
You belong on a stage. We will start in this room.
A good song walks into rooms you cannot.
The world is a big room. Project.
Soon the car next to you will be playing you.
Give them something to sing in the rain.
You are not background music.
Charts change. Choruses stay.
Your sound deserves a passport.
Somebody's bad day ends with your song.
Do not shrink the song to fit the room.
Sign the song like it is a promise.
Play it as if they already love you.
The best seat in the house is behind the mic.
Whoever hears this first is lucky.
Sing it so well that silence claps.
Some come to dance. Some come to heal. Bring both.
If one person cries and one person dances, you did it.
You are rehearsing for a life you already have.
The walls have heard it. Time to tell the city.
Main character, and also the soundtrack.
Fill the room, even if the room is only you.
Lights, camera, inhale.
They will say it happened overnight. Smile.`),
group('', 'Hey, real one|No filter today|Hey, you', `
Turn the feeling into a verse.
Say it how you feel it.
Your life is the longest song you will ever write.
Which story are we telling?
Bring that melody from your head.
The truth has a good beat to it.
You survived it. Now sing it.
Feelings do not expire. Record them.
What broke you has excellent acoustics.
Healing sounds like this.
You carry songs you have not met yet.
Joy is also deep. Write about joy.
Sing the thing you only say in prayer.
Every goodbye leaves a melody behind.
Your roots have rhythm.
You are allowed to be more than one genre.
The heart does not auto-correct. Neither should you.
Love is still the best sample.
Somewhere in the ache there is a groove.
Do not hide the tender part. Turn it up.
Sadness kept is heavy. Sadness sung is light.
Tell it as it was, then as you wish it was.
Be specific. That is how it becomes everyone's.
You do not have to be over it to write about it.
Anger is energy. Give it a tempo.
The song will say sorry better than you can.
Let the music hold what your hands cannot.
Tears are just lyrics without the paper.
Your mother tongue knows where it hurts.
Every home has a sound. What was yours?
You owe the child in you a chorus.
Miss them out loud.
Some memories only open with a melody.
Sing it for the ones who left early.
What you feel is not too much. It is material.
The realest thing you own is your story.
Do not perform the pain. Release it.
Hope has a very catchy chorus.
Forgive them in the verse. Forget them in the hook.
There is a song inside the thing you avoid.
Even your doubts keep good time.
Be gentle with yourself. Be ruthless with the verse.
Laugh in the second verse. Life does.
Truth is the only trend that lasts.
You cannot outrun a feeling. You can outsing it.
Write the love you want to hear.
Peace also deserves a banger.
You are the sample nobody else can clear.
A wound with a melody is a gift.
The heart speaks in loops. Listen for the change.
Say thank you in a song. It lasts longer.
Bring your whole self. The song has room.
Your story will be someone's survival guide.
What was meant to bury you grew a garden. Sing about it.
Honesty is a genre.
Every family has a song. Maybe it is yours to write.
You loved deeply. That is a full album.
Sing about home until it hears you.
The smallest moment can hold the biggest song.
Your mess is somebody's message.
Do not wait to feel ready. Feel, then go.
Lonely is a room. A song is a window.
Today's feeling will not come back. Catch it.
The song already knows. Ask it.
Leave a piece of you in it. You will grow back.
There is a verse in how they said your name.
Let it be real. Real is rare.`),
group('', 'Still rising|Hey, unstoppable|Keep going', `
A small idea is enough to begin.
Rough ideas become big records.
You are not starting over. You are starting deeper.
Nobody sees the roots. They only praise the tree.
Ten bad songs guard one great one. Keep writing.
Slow progress is still a climb.
Finish it. Finished teaches what perfect cannot.
Yesterday's demo is today's foundation.
Be a beginner loudly.
You are closer than you were last night.
Consistency is the quietest talent.
Do it badly today. Do it better tomorrow.
Legends are just people who did not stop.
The work is working on you too.
Plant the verse. Water it daily.
What you practise in private pays in public.
You are the long game.
Outwork your doubts. They get tired too.
Every hour in here is a brick.
Keep the receipts. Your growth is loud.
Talent opens the door. Discipline pays the rent.
One bar a day is a song a month.
Your next level sounds a little scary. Good.
Repetition is how grace is made.
Do not compare your verse one to their verse three.
You have already outgrown the last version.
Seeds do not make noise. Neither does progress.
The dream is free. The hours are not. Pay gladly.
Stay curious. It keeps the sound young.
Your future self is already dancing to this.
Trust the slow part.
You did not come this far for a voice note.
Let them doubt. Doubt makes good percussion.
Greatness is boring up close. Do it anyway.
Turn "one day" into a file name.
Failure is only a rough mix.
Ship it. The next one is waiting its turn.
Every expert has a folder they will never show you.
You do not need luck. You need Tuesday.
The hill is the workout.
Fall in love with the tenth take.
Progress has no applause track. Keep going.
The last ten minutes are where the song changes.
You built this ear one song at a time.
Start before you are inspired. Inspiration likes company.
The gap between you and it is just hours.
Stay in the room five minutes longer.
Rest if you must. Do not erase.
Your best song is still nervous to meet you.
Every no was only the metronome. Keep playing.
Nothing you made was wasted. It was practice.
Today counts, even if nobody is counting.
What is slow to grow is hard to uproot.
You are writing the version they will call effortless.
Small steps, big bass.
Improve by one breath.
Pressure made the diamond. Patience cut it.
Keep the standard high and the ego low.
Doors open for people who keep knocking in rhythm.
The path is loud with people who quit. Walk on.
You are not behind. You are composing.
Give it one more honest hour.
Know the rules so well that breaking them has style.
Your pace is a genre of its own.
Collect sounds, not excuses.
Become so good that silence misses you.`),
group('', 'Yo|Hey, rebel|What is good', `
Make the song only you would dare to.
Fear is a bad producer. Take over.
Go left. Everyone is on the right.
Nobody asked for it. That is why it is art.
Be wrong in an interesting way.
If they do not understand it yet, you are early.
Dare to be simple.
Safe songs are soon forgotten.
Do the strange version first.
You cannot be the wave and watch the shore.
Bet on your own sound.
The box is nice. Leave it.
Trends are borrowed clothes. Wear your own.
Be the reason a genre needs a new name.
Copy nobody. Thank everybody.
Let it be weird. Let it be you.
Bold is just honest with the volume up.
Press record like you have nothing to lose.
Say the quiet part in the chorus.
You were not made to fit a playlist.
The rule book was written by people who broke it.
Jump. The melody will meet you halfway.
Original is spelled with your name.
Risk it. A song is only a song until it is brave.
Never apologise for a high note.
Scared and singing is still singing.
Surprise yourself first.
The first person to clap should be you.
If you are the only one doing it, you are leading.
Walk in like the bassline.
Do not wait for a sign. You are holding the mic.
Make it so personal that nobody can steal it.
Break something. Maybe the pattern, maybe the internet.
Doubt knocks. Let it hear you singing.
Own the mistake until it becomes the style.
Two feet in. One take.
Sound like the future is asking you a question.
Your weird is someone's wonderful.
Take the solo.
Speak up. The song cannot do it alone.
Big voice, bigger heart, biggest dream.
Colour outside the bars.
Courage is a muscle. Sing with it.
If the door is closed, be the noise outside it.
Unfollow the map.
Be louder than your last excuse.
The brave take is usually the first one.
No crown needed. Wear the sound.
You are the plot twist.
Leave your comfort zone on mute.
There is no wrong way to be the first.
Kick the door. Then add reverb.
Write the song that would get you in trouble at dinner.
You are not too much. The speaker was too small.
Aim for goosebumps.
Make noise that means something.
Take up space. Then take up the whole chorus.
Go where the melody makes you nervous.
Do not blend in. Even the mix has a lead.
What would you make if it could not fail?
Say yes to the first idea. Argue with it later.
Stand by your sound. It has stood by you.`),
group('back', 'Welcome back|There you are|Look who is here|Good to see you', `
The mic missed you.
Everything is where you left it. Even the idea.
The booth kept your seat warm.
Pick up where the feeling stopped.
Your songs have been asking about you.
The beat is waiting for you.
Let us get back to the good part.
Drop your bag. Grab the melody.
The door was never locked.
You left a verse hanging. Go catch it.
The room sounds better already.
It was too quiet without you.
Silence had its turn.
Same place, sharper you.
The studio lights know your steps.
You came back. That is the whole secret.
Close the door. Open the song.
Leave the world outside. It can listen later.
This is your corner of the noise.
Put the phone on silent. Oh wait, it is the studio.
Your seat, your sound, your rules.
Home is where the mic is.
Shoes off. Sound on.
The night shift of the soul has started.
Sit. Breathe. Begin.
Nobody here but you and the good ideas.
We saved you some silence.
The walls are ready for a new secret.
Back to the lab. Bring the strange idea.
Something in here has your name on it.
Let us make the trip worth it.
Your unfinished songs send their love.
You brought the weather in with you. Good.
The only appointment that matters just started.
Another day, another layer.
This room has seen you win before.
Welcome to the part of the day that is yours.
Hang up your worries. Pick up the headphones.
You again. Good. We were getting bored.
The quiet was only holding your place.`),
group('h4-12', 'Good morning|Rise and shine|Morning', `
Fresh voice, fresh verse.
The day is new. So is your next song.
Coffee first, or chorus first?
The sun rose on time. Now it is your cue.
Morning voice has its own soul. Record it.
Before the world gets loud, get honest.
The birds have already released something.
Write it before the day edits you.
A clean sky, a clean page.
Dreams are still warm. Hum what is left of them.
Wake the bass gently.
The first thought of the day is often the best hook.
Early light, low notes.
Stretch the body. Stretch the vowel.
Today has no fingerprints on it yet.
Rise. The melody is already up.
Catch the song before the emails catch you.
The dawn does not announce itself. It simply arrives. Do that.
Open the curtains. Open the project.
Breakfast for the body, a verse for the rest.
Yesterday is a finished track. Next.
The quietest hour gives the clearest take.
Let the kettle set the tempo.
You woke up. The song did too.
Morning is an intro. Make it a good one.
Half the city is asleep. Get a head start.
Write one line before the world has an opinion.
Sunlight is free mastering.
Begin soft. The day will find its drop.
Good songs also get up early.
Plant something before noon.
The cock crowed. That was your count-in.
New light on an old verse changes everything.
Say good morning to the mic. It answers.
You have the whole day in front of you and no bars yet.`),
group('h12-17', 'Good afternoon|Hey, sunshine|Afternoon', `
Got a hook stuck in your head?
A quick verse before the day goes?
Half the day left. Plenty for a chorus.
Lunch break, or breakthrough?
The sun is high. Aim there.
Steal ten minutes. Return with a melody.
The day is on verse two. Make it interesting.
Heat outside, heat inside.
The world is busy. Be busy with something that lasts.
Midday is a bridge. Cross it singing.
Traffic has rhythm if you listen kindly.
Turn the afternoon into an A side.
Slow hour? Fast tempo.
Everyone is tired. Wake them with something.
Bring the shade. Bring the bass.
The day has had its say. Your turn.
A nap or a hook. Both are healing.
Between two meetings there is room for eight bars.
Keep the momentum. Change the melody.
This hour is usually wasted. Not today.
Your best idea might be hiding behind lunch.
The sun does not take a break. Fine, take a short one.
A song started now is a song played tonight.
Look up from the screen. There is your lyric.
Afternoon light is kind to second drafts.
Fold the day in half. Write in the crease.
The clock says two. The heart says chorus.
Make this the hour you talk about later.`),
group('h17-22', 'Good evening|Hey, evening star|Evening', `
Studio time.
Leave the day outside. Bring the voice.
Tonight we finish something.
The sky is fading in. So can you.
Turn today into something you can play back.
The day happened to you. Now answer.
Golden hour, golden take.
Loosen the collar. Tighten the verse.
The generator hums in tune. Use it.
Work is over. The work begins.
The best stories are told after sunset.
Dim the light. Raise the fader.
Tell the mic about your day.
What did today sound like?
The evening is a slow song with good drums.
Trade the news for a new verse.
Let the city be your backing vocals.
Sit down. The sun has clapped for you already.
What you could not say today, sing tonight.
The street is quieter. Your ideas are not.
Dinner can wait eight bars.
Wash off the day with a melody.
Every sunset is an outro done right.
You gave the day your hands. Give the night your voice.
The lights are coming on. So is the feeling.
Tonight the couch is a stage.
Settle in. The good part starts now.
Rewind the day. Keep the best second.`),
group('h22-4', 'Still up|Hey, night owl|Late one', `
Late nights make the best records.
The city is quiet. Your turn.
Night session?
The moon does not need an audience. It shows up.
Whisper takes only. The house is asleep.
Dark outside, bright in here.
The night keeps secrets well. Tell it yours.
Everyone is dreaming. You are building.
Midnight is only the day's bridge.
Stars are proof that dark rooms work.
The best ideas are afraid of daylight.
Sleep is calling. The song called first.
Nobody texts at this hour. Perfect.
Night is when the heart speaks without editing.
Low light, low end.
Insomnia, or inspiration? Record it and see.
The world is on pause. Press play.
Let the neighbours dream to it.
3 a.m. truths make 3 minute songs.
The night has excellent reverb.
One more take, then rest. We both know that is a lie.
Quiet hours, loud thoughts.
The moon is the only spotlight you need.
Tomorrow will thank you or yawn at you. Worth it.
Owls do not explain themselves either.
While they sleep on you, stay awake.
The dark is a good listener.
Write the song you would only play at night.
The clock is tired. You are not.
Ghosts of old verses visit at this hour. Let them in.
Night falls. Melodies rise.
Good ideas arrive barefoot after midnight.
Save it before you sleep. Dreams forget.
Even the silence is in tune tonight.
The last one awake writes the ending.
Rest is part of the song too. Do not skip it.`),
group('d1', 'Happy Monday|New week', `
Monday is only the first beat of the bar.
New week, new verse. The old one was good too.
They fear Mondays. You write them.
Start the week on the one.
Monday needs a better soundtrack. You know what to do.
Seven days ahead. Give one of them a song.
Set the tempo for the week.
Mondays are blue. Blue is a genre.`),
group('d2', 'Happy Tuesday|Hey there', `
Tuesday is where the quiet work happens.
Nobody writes songs about Tuesday. Be the first.
The week is warming up. So are you.
Ordinary day, extraordinary take.
Tuesday: no pressure, all pocket.
A plain day is a clean canvas.`),
group('d3', 'Happy Wednesday|Halfway there', `
Midweek. Time for the bridge.
Halfway there. Build the chorus.
Wednesday is the pre-chorus of the week.
Keep the middle strong. That goes for songs too.
Over the hump and into the hook.
Middle of the week, centre of the mix.`),
group('d4', 'Happy Thursday|Nearly there', `
Almost Friday. Almost finished. Go.
Thursday is the build-up. Let it rise.
One more push before the drop.
Finish it today and it is out tomorrow.
Throw it back or push it forward. Both work today.
The weekend is tuning up. Join in.`),
group('d5', 'Happy Friday|It is Friday', `
It is Friday. Make some noise.
Release day energy.
Friday drops. So should you.
The weekend needs a song. Got one?
New music Friday. Why not yours?
Payday for the soul.
End the week on a high note. Literally.
Tonight has a dress code: loud.`),
group('d6', 'Happy Saturday|Weekend mode', `
Saturday belongs to the drums.
No alarms. Only ad-libs.
Somebody's party needs this beat.
Weekend voice, weekday discipline.
Saturday night is a tempo.
Play first. Think on Monday.
The streets are dancing. Send them something.`),
group('d0', 'Happy Sunday|Easy Sunday', `
Slow Sunday, soft song.
Even the week takes a breath today.
Rest, reflect, record.
Sunday is for the songs that heal.
Let the choir in you out.
Give thanks in a major key.
A quiet day has the best harmonies.
Reset the week. Keep the melody.`),
group('D 01-01 01-02 01-03', 'Happy New Year|Hello, new year|A brand new year', `
New year, new verse, same fire.
Page one. Write something worth turning.
The first song of the year is yours to claim.
Last year was the demo. This is the album.
Twelve months, no bars yet. Fill them.
Start the year on your own beat.
The calendar is empty. The heart is not.
Resolve the chord, then the resolution.
Whatever last year muted, turn it up.
This year, finish the song.`),
group('D 12-31', "It is New Year's Eve|Last one of the year|One more night", `
One last take before the year fades out.
Every year deserves a good outro.
Tonight the countdown is your count-in.
What did this year sound like? Record it.
Leave the regrets in this year's mix.
Ten, nine, eight, and then your chorus.
You made it to the end of the album. Take a bow.
Thank the year. Even the sad parts had melody.
The fireworks are only percussion.
Close the year like a legend closes a set.`),
group('D 12-24 12-25', "Merry Christmas|It is Christmas|Season's best", `
Give the world a song. It fits everyone.
The best gifts cannot be wrapped. Sing one.
Peace on earth, bass in the room.
Home, family, and a melody everybody knows.
Even the angels were a choir.
Joy to the world, and to your mix.
Play something your grandmother would dance to.
Unwrap the idea you were saving.`),
group('D 12-26', 'Still festive|Happy Boxing Day', `
The rice is gone. The rhythm is not.
Open one more present: that unfinished song.
Slow day, full stomach, warm voice.
The visitors have left. The melody stayed.`),
group('D 12-10 12-11 12-12 12-13 12-14 12-15 12-16 12-17 12-18 12-19 12-20 12-21 12-22 12-23 12-27 12-28 12-29 12-30', 'It is December|Outside is calling|December mood', `
Every party is waiting for one song. Make it.
December has a tempo. Match it.
The whole city is a dance floor this month.
They are all outside. Give them a reason to stay out.
The year is ending loudly. Be part of the noise.
Finish strong. The last month carries the encore.
This month the DJ needs you.
Dust in the air, drums in the street.
Homecomings, long tables, loud speakers.
Write the song they will miss in January.`),
group('D 02-14', "Happy Valentine's Day|Love is in the air|Hey lover", `
Roses wilt. Love songs do not.
Say it in a song. Cards get lost.
Write the love song you never received.
Single? That is an album. Taken? That is a single.
Today even the drums are holding hands.
Love is a chorus. Heartbreak writes the verse.
Be somebody's slow dance.`),
group('D 02-13', 'On the air|Tune in', `
It is World Radio Day. Imagine your song on it.
Somewhere a radio is waiting for your name.
Wave after wave, somebody is listening.`),
group('D 03-08', "Happy Women's Day|To the women in the music", `
Behind every great song there is a woman someone listened to.
Sing for the hands that raised you.
Her voice moved the room first. Honour it.
Thank a woman in a verse today.`),
group('D 03-21', 'Happy Poetry Day|Dear poet', `
It is World Poetry Day. Your bars qualify.
A rapper is a poet with better drums.
Poems learned to dance and became songs.`),
group('D 04-01', 'No jokes today|Seriously', `
The only joke today is thinking you cannot do it.
Fool them. Drop something great.
They will think it is a prank. It is a hit.`),
group('D 04-16', 'Happy Voice Day|Raise your voice', `
It is World Voice Day. Yours counts.
One day a year for the voice. Use yours for all of them.
Billions of voices. Still only one like this.`),
group('D easter', 'Happy Easter|Risen and ready|A bright Easter', `
Even the sun is singing a comeback song.
New life, new lyrics.
Every ending is allowed to rise.
The stone rolled away. So can the block in your verse.
Hope is back on the playlist.`),
group('D eid', 'Eid Mubarak|Blessed Eid|A joyful Eid', `
A full table, a grateful heart, a gentle song.
Give thanks first. The melody follows.
May your day be sweet and your sound be kind.
Joy shared is joy in harmony.`),
group('D 05-01', "Happy Workers' Day|Hey, hard worker", `
You worked for this ear. Enjoy it today.
Every hit has overtime in it.
Rest your hands. Lend us your voice.`),
group('D 05-25', 'Happy Africa Day|Child of the drum', `
The drum was here first. It is still speaking.
A whole continent is your rhythm section.
Fifty-four countries, one heartbeat.
Carry home into the hook.`),
group('D 05-27', "Happy Children's Day|Hey, big kid", `
The child in you had the best melodies.
Play today. That is an order.
Make something your eight year old self would brag about.`),
group('D ng 06-12', 'Happy Democracy Day|Your voice counts', `
Use your voice. It was paid for.
Every verse is a vote for what you believe.
Speak freely. Then add drums.`),
group('D 06-21', 'Happy Music Day|Today is your day', `
World Music Day. In other words, your birthday too.
Today the whole planet is on your side.
Play it outside. Everyone else is.
One day for music? You gave it your life.`),
group('D ng 10-01', 'Happy Independence Day|Green, white and gifted|Naija to the world', `
Free people sing the loudest.
Green, white, and a whole lot of rhythm.
The world is dancing to us. Give them another one.
Raised by this land. Heard by every other.
Carry the flag in your flow.
Our stories, our sound, our turn.`),
group('D 10-31', 'Spooky season|Boo', `
Scare them with how good it is.
No mask today. Sing as yourself.
Haunt them with the hook.`),
group('D 11-19', "Happy Men's Day|To the men in the music", `
Tenderness is strength in a lower key.
Say the thing men are told to swallow. Sing it.
Call your brother. Then write the song.`),
group('D 01-04 01-05 01-06 01-07 01-08 01-09 01-10 01-11 01-12 01-13 01-14 01-15 01-16 01-17 01-18 01-19 01-20', 'Still a new year|January you', `
January is long. So is an album. Coincidence?
Broke month, rich ideas.
The year is still tuning up. Get in early.
Resolutions fade. Records stay.
The slow month builds the strong voice.`),
];
